import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { inspectPay, installmentPlan, moneyInput, monthAfter, salaryScenario } from './payInsights';

function sheet(reference: string, discount = 10000) {
  return { reference, net: (500000 - discount) as Centavos, items: [
    { code: '100001', nature: 'Provento' as const, description: 'Subsídio', quantity: null, cents: 500000 as Centavos },
    { code: '200002', nature: 'Desconto' as const, description: 'Plano', quantity: null, cents: discount as Centavos },
  ] };
}

describe('Análise local da folha', () => {
  const prior = ['2026-01', '2026-02', '2026-03'].map(ref => sheet(ref));
  it('identifica a alta e mede a diferença sem treinar com o mês testado', () => {
    const review = inspectPay(sheet('2026-04', 15000), prior, 3);
    expect(review.alerts.map(a => a.delta)).toEqual([-5000]);
    expect(review.error).toBe(-5000);
    expect(review.next?.net).toBe(490000);
  });
  it('não usa o futuro ou lacunas como valores zerados', () => {
    const review = inspectPay(sheet('2026-05'), [...prior, sheet('2026-06')], 3);
    expect(review.count).toBe(2);
    expect(review.next).toBeNull();
    expect(review.error).toBeNull();
  });
  it('não incorpora extras recorrentes ou décimo terceiro ao bruto regular', () => {
    const months = prior.map(s => ({ ...s, items: [...s.items, ...['AC4', '13º'].map(description => ({ ...s.items[0]!, description }))] }));
    expect(inspectPay(sheet('2026-04'), months, 6).next?.gross).toBe(500000);
  });
  it('considera o vale recorrente sem repetir férias ou retroativos', () => {
    const months = prior.map(s => ({ ...s, items: [...s.items,
      { ...s.items[0]!, code: '100667', description: 'AC5', cents: 50000 as Centavos },
      { ...s.items[0]!, code: '123456', description: 'Retroativo de férias' },
    ] }));
    expect(inspectPay(sheet('2026-04'), months, 6).next?.gross).toBe(550000);
  });
  it('usa o valor novo quando ele já se repetiu, em vez da mediana de antes do aumento', () => {
    const raised = (ref: string) => { const s = sheet(ref, 12000); s.items[0]!.cents = 600000 as Centavos; return s; };
    const next = inspectPay(raised('2026-05'), [...prior, raised('2026-04')], 6).next;
    expect(next).toMatchObject({ gross: 600000, discounts: 12000, net: 588000 });
    // Um mês só diferente ainda pode ser exceção: vale a mediana.
    expect(inspectPay(raised('2026-04'), prior, 6).next?.gross).toBe(500000);
  });
  it('deixa fora o desconto que só devolve um provento eventual de mesmo nome e valor', () => {
    const withUniform = (s: ReturnType<typeof sheet>) => ({ ...s, items: [...s.items,
      { ...s.items[0]!, code: '200041', description: 'ABONO FARDAMENTO', cents: 4000 as Centavos },
      { ...s.items[1]!, code: '200042', description: 'FARDAMENTO', cents: 4000 as Centavos },
    ] });
    expect(inspectPay(withUniform(sheet('2026-04')), prior.map(withUniform), 6).next?.net).toBe(490000);
  });
  it('mantém o imposto do salário na previsão quando o do 13º tem o mesmo valor', () => {
    const december = sheet('2026-04', 12000);
    december.items[1]!.description = 'IRRF';
    december.items.push({ ...december.items[1]!, code: '800005', description: 'IRRF - 13 SAL.' });
    const months = prior.map((m, i) => ({ ...m, items: m.items.map((item, n) => n === 1
      ? { ...item, description: 'IRRF', cents: (i === prior.length - 1 ? 12000 : item.cents) as Centavos } : item) }));
    expect(inspectPay(december, months, 6).next).toMatchObject({ gross: 500000, discounts: 12000, net: 488000 });
  });
  it('trata substituição de desconto e identifica ausências', () => {
    const current = sheet('2026-04');
    current.items[1]!.description = 'Associação';
    expect(inspectPay(current, prior, 6).alerts.map(a => a.delta).sort()).toEqual([-10000, 10000]);
  });
  it('simula diferenças em centavos sem multiplicar extras', () => {
    expect(salaryScenario(720000, 1000000, 10, 0, 0, 35000)).toEqual({ raise: 100000, delta: 65000, net: 785000 });
    expect(salaryScenario(100, 101, 50, 0, 0, 0)?.raise).toBe(51);
    expect(salaryScenario(100, 0, 0, 0, 0, 101)).toBeNull();
    expect(moneyInput('1.200,02')).toBe(120002);
    expect(moneyInput('1.2')).toBeNull();
  });
  it('distingue a última parcela do primeiro mês livre e rejeita duplicidade', () => {
    const s = sheet('2026-12');
    const loan = { ...s.items[1]!, quantity: '11 de 12' };
    expect(installmentPlan({ ...s, items: [loan] })[0]).toMatchObject({ remaining: 1, end: '2027-01' });
    expect(monthAfter('2026-12', 2)).toBe('2027-02');
    expect(installmentPlan({ ...s, items: [loan, loan] })[0]?.ambiguous).toBe(true);
  });
});
