import { describe, expect, it } from 'vitest';
import { computeAnnualAdjustment, type AnnualInput } from './taxEngine';
import { buildFilingGuide } from './filingGuide';

// Cenários sintéticos, sem dados reais.
const input: AnnualInput = {
  calendarYear: 2026,
  taxableIncomeCents: 10_000_000,
  withholdingCents: 900_000,
  officialPensionCents: 1_100_000,
  healthCents: 400_000,
  dependents: 1,
  educationByPersonCents: [0, 300_000],
  exclusive: { decimoCents: 800_000, decimoWithholdingCents: 90_000 },
};

const fichas = (g: ReturnType<typeof buildFilingGuide>) => g.sections.map(s => s.ficha);

describe('buildFilingGuide', () => {
  it('leva cada valor à ficha certa com a fonte do documento', () => {
    const g = buildFilingGuide(input, computeAnnualAdjustment(input));
    expect(fichas(g)).toEqual([
      'Identificação do Contribuinte', 'Dependentes', 'Rendimentos Tributáveis Recebidos de Pessoa Jurídica',
      'Pagamentos Efetuados', 'Bens e Direitos', 'Dívidas e Ônus Reais', 'Resumo da Declaração',
    ]);
    const pj = g.sections.find(s => s.ficha.startsWith('Rendimentos Tributáveis'))!;
    expect(pj.fields.find(f => f.field === 'Imposto retido na fonte')?.valueCents).toBe(900_000);
    expect(pj.fields.find(f => f.field === '13º salário')?.valueCents).toBe(800_000);
    const pay = g.sections.find(s => s.ficha === 'Pagamentos Efetuados')!;
    expect(pay.fields.map(f => f.valueCents)).toEqual([400_000, 300_000]);
    expect(g.disclaimer).toContain('Não substitui um contador');
  });

  it('sem dependentes e sem pagamentos, não mostra essas fichas', () => {
    const plain: AnnualInput = { calendarYear: 2026, taxableIncomeCents: 5_000_000, withholdingCents: 100_000 };
    const g = buildFilingGuide(plain, computeAnnualAdjustment(plain));
    expect(fichas(g)).not.toContain('Dependentes');
    expect(fichas(g)).not.toContain('Pagamentos Efetuados');
  });

  it('avisa retenção incoerente e PGBL sem previdência oficial', () => {
    const odd: AnnualInput = { calendarYear: 2026, taxableIncomeCents: 1_000_000, withholdingCents: 500_000, privatePensionCents: 100_000 };
    const g = buildFilingGuide(odd, computeAnnualAdjustment(odd));
    const warnings = g.sections.flatMap(s => s.checks).filter(c => c.level === 'warning').map(c => c.text).join(' ');
    expect(warnings).toContain('imposto retido parece alto');
    expect(warnings).toContain('só é dedutível');
  });

  it('nunca sugere valor de bens: só orienta coerência com valores reais', () => {
    const g = buildFilingGuide(input, null);
    const bens = g.sections.find(s => s.ficha === 'Bens e Direitos')!;
    expect(bens.fields.every(f => f.valueCents === null)).toBe(true);
    expect(bens.checks.map(c => c.text).join(' ')).toContain('nunca use valores que não sejam os reais');
    expect(fichas(g)).not.toContain('Resumo da Declaração');
  });

  it('financiamento com o bem em garantia vai só para Bens e Direitos', () => {
    const g = buildFilingGuide(input, null);
    const text = (ficha: string) => g.sections.find(s => s.ficha === ficha)!.checks.map(c => c.text).join(' ');
    expect(text('Bens e Direitos')).toContain('o que foi pago no ano');
    expect(text('Dívidas e Ônus Reais')).toContain('não entra aqui');
  });
});
