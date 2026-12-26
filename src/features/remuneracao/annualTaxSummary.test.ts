import { prefillFromPayrollSummary } from '../ir/tax/fromPayrollSummary';
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { suggestEarningType } from './annualEarningsComposition';
import {
  annualTaxSummary, annualTaxSummaryCsv, suggestIncomeTaxClassification, suggestIncomeTaxType, suggestTaxClassification,
  suggestTaxDeductionType,
} from './annualTaxSummary';

const cents = (n: number) => n as Centavos;
const period = { gross: cents(0), discounts: cents(0), net: cents(0), payment: null };
const payroll: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Vencimento fictício', nature: 'Provento', months: [cents(600000)], total: cents(600000) },
    { code: '900002', description: '13º salário fictício', nature: 'Provento', months: [cents(50000)], total: cents(50000) },
    { code: '900010', description: 'IRRF fictício', nature: 'Desconto', months: [cents(40000)], total: cents(40000) },
    { code: '900011', description: 'IR sobre 13º fictício', nature: 'Desconto', months: [cents(3000)], total: cents(3000) },
    { code: '900012', description: 'Contribuição previdenciária fictícia', nature: 'Desconto', months: [cents(70000)], total: cents(70000) },
    { code: '900013', description: 'Assistência à saúde fictícia', nature: 'Desconto', months: [cents(20000)], total: cents(20000) },
    { code: '900014', description: 'Empréstimo consignado fictício', nature: 'Desconto', months: [cents(15000)], total: cents(15000) },
    { code: '900015', description: 'Lançamento sem nome conhecido', nature: 'Desconto', months: [cents(500)], total: cents(500) },
  ],
  months: [{ ...period, gross: cents(650000) }],
  totals: { gross: cents(650000), discounts: cents(148500), net: cents(501500) },
};

describe('resumo anual para o Imposto de Renda', () => {
  it.each(['13,5%', '13.50 %', '0,13%', '13,13%', '13%', '13 dias'])('não interpreta %s como 13º', (suffix) => {
    expect(suggestTaxDeductionType(`IRRF ${suffix}`)).toBe('withheld');
    expect(suggestEarningType(`Vencimento ${suffix}`)).toBe('regular');
    expect(suggestIncomeTaxType(`Vencimento ${suffix}`)).toBe('taxable');
  });

  it('preserva a indicação explícita de 13º junto do percentual', () => {
    expect(suggestTaxDeductionType('IRRF 13,5% sobre 13º salário')).toBe('withheldDecimo');
    expect(suggestEarningType('13º salário 13,5%')).toBe('decimo');
    expect(suggestIncomeTaxType('13º salário 13,5%')).toBeNull();
  });

  it('reconhece imposto retido, previdência, saúde e pensão pelo nome sem confundir com 13º de provento', () => {
    expect(suggestTaxDeductionType('IRRF')).toBe('withheld');
    expect(suggestTaxDeductionType('Imposto de Renda Retido')).toBe('withheld');
    expect(suggestTaxDeductionType('IR S/ 13º SALÁRIO')).toBe('withheldDecimo');
    expect(suggestTaxDeductionType('IPASGO Saúde')).toBe('health');
    expect(suggestTaxDeductionType('Contribuição GOIASPREV')).toBe('officialPension');
    expect(suggestTaxDeductionType('Funpresp')).toBe('privatePension');
    expect(suggestTaxDeductionType('FUNPRESP - contribuição do patrocinador')).toBeNull();
    expect(suggestTaxDeductionType('Prevcom participante + patrocinadora')).toBeNull();
    expect(suggestTaxDeductionType('Previdência complementar patronal')).toBeNull();
    expect(suggestTaxDeductionType('INSS do empregador')).toBeNull();
    expect(suggestTaxDeductionType('SPSM-GO inatividade - cota patronal')).toBeNull();
    expect(suggestTaxDeductionType('Proteção social pensão militar do empregador')).toBeNull();
    expect(suggestTaxDeductionType('SPSM inatividade + VGBL')).toBeNull();
    expect(suggestTaxDeductionType('Prevcom - contribuição do participante')).toBe('privatePension');
    expect(suggestTaxDeductionType('Previdência privada V.G.B.L.')).toBeNull();
    expect(suggestTaxDeductionType('PREV. COMPLEMENTAR V G B L')).toBeNull();
    expect(suggestTaxDeductionType('Previdência privada VGBL')).toBeNull();
    expect(suggestTaxDeductionType('PREV. COMPLEMENTAR - vgbl')).toBeNull();
    expect(suggestTaxDeductionType('Previdência privada Vida Gerador de Benefício Livre')).toBeNull();
    expect(suggestTaxDeductionType('Previdência privada PGBL')).toBe('privatePension');
    expect(suggestTaxDeductionType('Pensão alimentícia')).toBe('alimony');
    expect(suggestTaxDeductionType('Empréstimo consignado')).toBe('other');
    expect(suggestTaxDeductionType('Irmandade fictícia')).toBeNull();
  });
  it('deixa reversões para conferência e preserva escolhas manuais', () => {
    for (const name of [
      'Estorno de IRRF', 'Devolução IRRF 13º', 'Cancelamento FUNPRESP', 'Estorno INSS',
      'Reembolso plano de saúde', 'Estorno de previdência privada PGBL', 'IRRF devolvido',
      'Devoluções de previdência complementar', 'Contribuições canceladas INSS',
    ]) {
      expect(suggestTaxDeductionType(name)).toBeNull();
    }
    const reversed = {
      ...payroll,
      rubrics: payroll.rubrics.slice(2, 3).map(row => ({ ...row, description: 'Estorno de IRRF' })),
    };
    expect(suggestTaxClassification(reversed, { choices: {}, suggested: new Set() }).choices).toEqual({});
    const manual = { choices: { 0: 'other' as const }, suggested: new Set<number>() };
    expect(suggestTaxClassification(reversed, manual)).toEqual(manual);
  });

  it('preserva a conferência manual de SPSM mesmo ao refazer sugestões', () => {
    const military = { ...payroll, rubrics: payroll.rubrics.slice(2, 3).map(row => ({
      ...row, description: 'SPSM-GO inatividade',
    })) };
    const review = { choices: { 0: 'other' as const }, suggested: new Set<number>() };
    expect(suggestTaxClassification(military, review)).toEqual(review);
  });
  it('separa o 13º dos rendimentos e soma descontos por tipo, fechando com a ficha', () => {
    const tax = suggestTaxClassification(payroll, { choices: { 6: 'health' }, suggested: new Set() });
    expect(tax.choices).toEqual({ 2: 'withheld', 3: 'withheldDecimo', 4: 'officialPension', 5: 'health', 6: 'health' });
    expect([...tax.suggested]).toEqual([2, 3, 4, 5]);
    const summary = annualTaxSummary(payroll, { 0: 'regular', 1: 'decimo' }, tax.choices)!;
    expect(summary.earnings).toEqual({ withoutDecimo: 600000n, decimo: 50000n, unclassified: 0n });
    expect(summary.deductions).toMatchObject({
      withheld: 40000n, withheldDecimo: 3000n, officialPension: 70000n, health: 35000n, other: 0n, pending: 500n,
    });
    expect(summary.pendingDeductions).toBe(1);
  });
  it('não monta o resumo quando proventos ou descontos não fecham com os totais', () => {
    expect(annualTaxSummary({ ...payroll, totals: { ...payroll.totals, discounts: cents(1) } }, {}, {})).toBeNull();
    expect(annualTaxSummary({ ...payroll, totals: { ...payroll.totals, gross: cents(1) } }, {}, {})).toBeNull();
    expect(annualTaxSummary(payroll, {}, {})?.earnings).toEqual({ withoutDecimo: 650000n, decimo: 0n, unclassified: 650000n });
  });
  it('exporta só rótulos fixos e totais, sem descrição de rubrica', () => {
    const csv = annualTaxSummaryCsv(annualTaxSummary(payroll, { 1: 'decimo' }, { 2: 'withheld' })!)!;
    const lines = csv.split('\r\n');
    expect(lines[0]).toBe('Ano-calendário;Item;Valor na ficha (BRL)');
    expect(lines).toContain('2031;Rendimentos sem o 13º;6000,00');
    expect(lines).toContain('2031;13º salário;500,00');
    expect(lines).toContain('2031;Imposto retido (exceto 13º);400,00');
    expect(lines).toContain('2031;Descontos a revisar;1085,00');
    expect(lines).toContain('2031;Rendimentos a revisar;6000,00');
    expect(lines).toContain('2031;Rendimentos isentos ou não tributáveis;0,00');
    expect(csv).not.toMatch(/fictíci|9000/);
    expect(annualTaxSummaryCsv({ ...annualTaxSummary(payroll, {}, {})!, year: '=1+1' })).toBeNull();
  });
  it('sugere isentos e tributáveis pelo nome de forma conservadora', () => {
    expect(suggestIncomeTaxType('Diária de viagem')).toBe('exempt');
    expect(suggestIncomeTaxType('Ajuda de custo')).toBe('exempt');
    expect(suggestIncomeTaxType('Auxílio-alimentação')).toBe('exempt');
    expect(suggestIncomeTaxType('Salário-família')).toBe('exempt');
    expect(suggestIncomeTaxType('Abono pecuniário de férias')).toBe('exempt');
    expect(suggestIncomeTaxType('Férias indenizadas')).toBe('exempt');
    expect(suggestIncomeTaxType('Subsídio')).toBe('taxable');
    expect(suggestIncomeTaxType('1/3 de férias')).toBe('taxable');
    expect(suggestIncomeTaxType('Gratificação de função')).toBe('taxable');
    expect(suggestIncomeTaxType('Abono de permanência')).toBe('taxable');
    expect(suggestIncomeTaxType('Prêmio fictício')).toBeNull();
  });
  it('separa tributáveis, isentos e a revisar sem contar o 13º, fechando com os rendimentos sem 13º', () => {
    const withExempt: AnnualPayroll = {
      ...payroll,
      rubrics: [
        ...payroll.rubrics.slice(0, 2),
        { code: '900003', description: 'Diária fictícia', nature: 'Provento', months: [cents(30000)], total: cents(30000) },
        { code: '900004', description: 'Verba sem nome conhecido', nature: 'Provento', months: [cents(5000)], total: cents(5000) },
        ...payroll.rubrics.slice(2),
      ],
      totals: { ...payroll.totals, gross: cents(685000) },
    };
    const earnings = { 0: 'regular', 1: 'decimo' } as const;
    const income = suggestIncomeTaxClassification(withExempt, earnings, { choices: {}, suggested: new Set() });
    expect(income.choices).toEqual({ 0: 'taxable', 2: 'exempt' });
    const summary = annualTaxSummary(withExempt, earnings, {}, income.choices)!;
    expect(summary.income).toEqual({ taxable: 600000n, exempt: 30000n, pending: 5000n });
    expect(summary.earnings.withoutDecimo).toBe(635000n);
    expect(summary.incomeRows.map(row => row.code)).toEqual(['900001', '900003', '900004']);
    expect(summary.pendingIncome).toBe(1);
  });
});

it('HT11 · leva só totais mensais conciliados de uma fonte ao IR', () => {
  const sheet: AnnualPayroll = {
    ...payroll,
    year: '2026',
    months: [ { ...period, ...payroll.totals }, ...Array.from({ length: 11 }, () => period) ],
    rubrics: payroll.rubrics.map(row => ({ ...row, months: [row.total, ...Array<null>(11).fill(null)] })),
  };
  const summarize = (kind: 'regular' | 'extra' = 'regular') => annualTaxSummary(sheet, { 0: kind, 1: 'decimo' }, {
    2: 'withheld', 3: 'withheldDecimo', 4: 'officialPension', 5: 'health', 6: 'other', 7: 'other',
  }, { 0: 'taxable' })!;
  const summary = summarize();
  expect(summarize('extra').forecastHistory?.[0]).toMatchObject({ regularCents: 0, taxableIncomeCents: 600000 });
  expect(prefillFromPayrollSummary(summary)?.forecastHistory).toEqual([{
    month: 1, taxableIncomeCents: 600000, regularCents: 600000, withholdingCents: 40000, officialPensionCents: 70000,
  }]);
  for (const savedCoverage of [{ months: 1, sources: 2 }, { months: 2, sources: 1 }]) {
    expect(prefillFromPayrollSummary({ ...summary, savedCoverage })?.forecastHistory).toBeUndefined();
  }
  expect(annualTaxSummary(sheet, {}, {})?.forecastHistory).toBeUndefined();
  sheet.months[2] = sheet.months[0]!;
  expect(summarize().forecastHistory).toBeUndefined();
});
