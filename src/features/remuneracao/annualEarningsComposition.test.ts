import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { proventoLabel, annualEarningsByMonth, annualEarningsComposition, suggestEarningClassification, suggestEarningType } from './annualEarningsComposition';

const cents = (n: number) => n as Centavos;
const periods = { gross: cents(0), discounts: cents(0), net: cents(0), payment: null };
const fixture: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Base fictícia', nature: 'Provento', months: [cents(500000), cents(500000)], total: cents(1000000) },
    { code: '900002', description: '13º no texto fictício', nature: 'Provento', months: [null, cents(10000)], total: cents(10000) },
    { code: '900002', description: 'Outro lançamento', nature: 'Provento', months: [cents(0), cents(12000)], total: cents(12000) },
    { code: '900003', description: 'Estorno fictício', nature: 'Provento', months: [cents(-100), cents(0)], total: cents(-100) },
    { code: '900001', description: 'Desconto fictício', nature: 'Desconto', months: [cents(90000), cents(90000)], total: cents(180000) },
  ],
  months: [{ ...periods, gross: cents(499900) }, { ...periods, gross: cents(522000) }],
  totals: { gross: cents(1021900), discounts: cents(180000), net: cents(841900) },
};

describe('composição de proventos da ficha anual', () => {
  it('não deduz o tipo pelo nome da rubrica e não confunde bruto com líquido', () => {
    expect(annualEarningsComposition(fixture, null, {})?.totals).toEqual({
      regular: 0n, benefit: 0n, extra: 0n, occasional: 0n, decimo: 0n, pending: 1021900n,
    });
  });
  it('preserva código repetido, zero, lacuna e estorno, sem alterar o bruto', () => {
    const choices = { 0: 'regular', 1: 'extra', 2: 'decimo' } as const;
    expect(annualEarningsComposition(fixture, 1, choices)).toMatchObject({
      gross: 522000n, totals: { regular: 500000n, benefit: 0n, extra: 10000n, occasional: 0n, decimo: 12000n, pending: 0n },
    });
    const january = annualEarningsComposition(fixture, 0, choices)!;
    expect(january.rows.map(row => [row.index, row.value])).toEqual([[0, 500000], [2, 0], [3, -100]]);
    expect(january.totals.pending).toBe(-100n);
  });
  it('não apresenta subtotais como completos quando não fecham com o bruto', () => {
    expect(annualEarningsComposition({ ...fixture, totals: { ...fixture.totals, gross: cents(1021901) } }, null, {})).toBeNull();
    expect(annualEarningsComposition(fixture, 12, {})).toBeNull();
  });
});

describe('sugestão de tipo pelo nome da rubrica', () => {
  it('reconhece 13º, extras e salário regular sem confundir 1/3 de férias com 13º', () => {
    expect(suggestEarningType('ADIANT. 13º SALÁRIO')).toBe('decimo');
    expect(suggestEarningType('Gratificação Natalina')).toBe('decimo');
    expect(suggestEarningType('DECIMO TERCEIRO')).toBe('decimo');
    expect(suggestEarningType('ADICIONAL 1/3 DE FÉRIAS')).toBe('occasional');
    expect(suggestEarningType('Serviço Extraordinário')).toBe('extra');
    expect(suggestEarningType('Diárias de viagem')).toBe('extra');
    expect(suggestEarningType('VENCIMENTO')).toBe('regular');
    expect(suggestEarningType('Subsídio')).toBe('regular');
    expect(suggestEarningType('Abono de permanência')).toBe('regular');
    expect(suggestEarningType('Base fictícia')).toBeNull();
    expect(suggestEarningType('Código 2013 de exemplo')).toBeNull();
  });
  it('distingue benefício, serviço e pagamentos eventuais sem forçar casos ambíguos', () => {
    const row = { code: '100667', description: 'INDENIZACAO AUX. ALIM. - AC5' };
    expect(proventoLabel(row)).toBe('Vale-alimentação (AC5) · ' + row.description);
    expect(proventoLabel({ ...row, nature: 'Desconto' })).toBe(row.description);
    expect(suggestEarningType(row.description, row.code)).toBe('benefit');
    expect(suggestEarningType('Auxílio', row.code)).toBe('benefit');
    expect(suggestEarningType('Vale-alimentação')).toBe('benefit');
    expect(suggestEarningType('AC-4')).toBe('extra');
    expect(suggestEarningType('Subsídio retroativo')).toBe('occasional');
    expect(suggestEarningType('Estorno AC5', row.code)).toBeNull();
    expect(suggestEarningType('AC4 e AC5', row.code)).toBeNull();
    expect(suggestEarningType('13º salário', row.code)).toBeNull();
    const next = suggestEarningClassification(fixture, { choices: { 1: 'pending' }, suggested: new Set() });
    expect(next.choices).toEqual({ 1: 'pending' });
  });
  it('preenche só proventos sem escolha e marca o que foi sugerido', () => {
    const named: AnnualPayroll = {
      ...fixture,
      rubrics: [
        { ...fixture.rubrics[0]!, description: 'Vencimento fictício' },
        { ...fixture.rubrics[1]!, description: '13º salário fictício' },
        { ...fixture.rubrics[2]!, description: 'Férias fictícias' },
        fixture.rubrics[3]!,
        { ...fixture.rubrics[4]!, description: 'Desconto 13º fictício' },
      ],
    };
    const next = suggestEarningClassification(named, { choices: { 2: 'regular' }, suggested: new Set() });
    expect(next.choices).toEqual({ 0: 'regular', 1: 'decimo', 2: 'regular' });
    expect([...next.suggested]).toEqual([0, 1]);
    expect(annualEarningsComposition(named, null, next.choices)?.totals).toEqual({
      regular: 1012000n, benefit: 0n, extra: 0n, occasional: 0n, decimo: 10000n, pending: -100n,
    });
  });
  it('separa os tipos mês a mês e aponta o mês que não fecha com o bruto', () => {
    const months = annualEarningsByMonth(fixture, { 0: 'regular', 1: 'extra', 2: 'decimo' });
    expect(months[1]?.totals).toEqual({ regular: 500000n, benefit: 0n, extra: 10000n, occasional: 0n, decimo: 12000n, pending: 0n });
    const broken = annualEarningsByMonth({ ...fixture, months: [fixture.months[0]!, { ...fixture.months[1]!, gross: cents(1) }] }, {});
    expect(broken[1]?.totals).toBeNull();
  });
});
