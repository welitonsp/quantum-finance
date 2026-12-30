import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { savedYear } from './savedPayroll';
import { annualTaxSummary, emptyIncomeTaxClassification, emptyTaxClassification, suggestIncomeTaxType } from './annualTaxSummary';
import { emptyEarningClassification } from './annualEarningsComposition';
import { analyzeGoPayroll } from './goPayroll';
import { incomeBasis } from './taxBasis';
import { useAnnualReview } from './useAnnualReview';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import { parseIncomeFiles } from '../ir/tax/goIncome';
import { prefillFromPayrollSummary } from '../ir/tax/fromPayrollSummary';
import { reconcileIncome, reviewForConsultant } from '../ir/tax/reconcileIncome';
import { buildTaxChatAnswer, snapshotFromResult } from '../ir/tax/taxChat';
import { computeAnnualAdjustment } from '../ir/tax/taxEngine';
import DocumentComparison from '../ir/DocumentComparison';

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: vi.fn() }));

const empty = { income: emptyIncomeTaxClassification, tax: emptyTaxClassification, earnings: emptyEarningClassification };
const cents = (n: number) => n as Centavos;
const item = (code: string, description: string, n: number, nature: 'Provento' | 'Desconto' = 'Provento') =>
  ({ code, description, nature, quantity: null, cents: cents(n) });

// Identificadores, rubricas e quantias fictícios.
function year(count = 12, description = 'Serviço extraordinário AC-4') {
  return savedYear(Array.from({ length: count }, (_, i) => ({
    reference: '2026-' + String(i + 1).padStart(2, '0'),
    gross: cents(670000 + (i === 11 ? 600000 : 0)), discounts: cents(95000 + (i === 11 ? 30000 : 0)),
    net: cents(575000 + (i === 11 ? 570000 : 0)),
    items: [
      item('1', 'Subsídio', 600000), item('2', description, 50000),
      item('3', 'Diárias de viagem', 15000), item('4', 'Auxílio alimentação', 5000),
      item('5', 'IRRF', 30000, 'Desconto'), item('6', 'IPASGO', 5000, 'Desconto'),
      item('7', 'SPSM-GO', 60000, 'Desconto'),
      ...(i === 11 ? [item('8', '13º salário', 600000), item('9', 'IRRF 13º', 30000, 'Desconto')] : []),
    ],
  }))).payroll;
}

it('separa o vale da remuneração fixa sem mudar a análise fiscal pelo nome', () => {
  const sheet = year(6);
  sheet.rubrics[3]!.code = '100667';
  sheet.rubrics[3]!.description = 'INDENIZACAO AUX. ALIM. - AC5';
  const next = analyzeGoPayroll(sheet, empty);
  expect(next.earnings.choices[3]).toBe('benefit');
  expect(next.income.choices[3]).toBe('exempt');
  expect(prepare(sheet).forecastHistory?.[0]?.regularCents).toBe(600000);
});

function prepare(payroll = year()) {
  const { earnings, tax, income } = analyzeGoPayroll(payroll, empty);
  const summary = annualTaxSummary(payroll, earnings.choices, tax.choices, income.choices)!;
  return prefillFromPayrollSummary(summary)!;
}
const pdf = `Exercício de 2027 | Ano-Calendário de 2026
1. Fonte Pagadora 11.111.111/0001-00
2. Pessoa Física Beneficiária CPF 000.000.000-00
3. Rendimentos Tributáveis ***72.000,00 ***7.200,00 ***0,00 ***0,00 ***3.600,00
4. Rendimentos Isentos ***0,00 ***0,00 3. Diárias e ajudas de custo ***7.800,00
***0,00 ***0,00 ***0,00 ***0,00 ***0,00 ***600,00
5. Rendimentos Sujeitos à Tributação Exclusiva ***5.700,00 ***300,00
6. Rendimentos Recebidos Acumuladamente ***0,00 ***0,00 ***0,00 ***0,00 ***0,00 ***0,00
7. Informações Complementares Plano de Saúde - IPASGO 00.000.000/0001-00 ***200,00
Plano de Saúde - IPASGO 00.000.000/0002-00 ***400,00
8. Responsável`;
const row = parseIncomeFiles([pdf])[0]!;

describe('Modelo de Goiás', () => {
  it('concilia doze contracheques e o informe sem duplicar AC4, IPASGO ou 13º', () => {
    const sheet = year();
    const before = structuredClone(sheet);
    const prefill = prepare(sheet);
    expect(sheet).toEqual(before);
    expect(prefill.missingData).toEqual([]);
    expect(analyzeGoPayroll(sheet, empty).earnings.choices[3]).toBe('benefit');
    expect(prefill.input).toMatchObject({ taxableIncomeCents: 7200000, otherIncomeCents: 840000,
      healthCents: 60000, withholdingCents: 360000, officialPensionCents: 720000,
      exclusive: { decimoCents: 600000, decimoWithholdingCents: 30000 } });
    expect(prefill.exemptBreakdown).toEqual({ ac4: 600000, allowances: 780000, other: 60000 });
    const result = reconcileIncome(row, prefill, true)!;
    expect(result.items).toHaveLength(9);
    expect(result).toMatchObject({ differences: 0, unavailable: 0, pending: [], months: [] });
    expect(reconcileIncome(row, prefill, false)).toBeNull();
  });

  it.each(['AC4', 'AC 4', 'AC - 4', 'AC–4', 'AC4 SERVIÇO EXTRAORDINÁRIO'])('reconhece %s só no modelo escolhido', description => {
    expect(suggestIncomeTaxType(description)).toBeNull();
    expect(prepare(year(12, description)).exemptBreakdown?.ac4).toBe(600000);
    expect(incomeBasis(description, 'exempt')?.norm).toBe('PGE-GO');
  });

  it('não confunde hora extra, prefixos, estorno ou rubrica mista', () => {
    expect(prepare(year(12, 'Hora extra')).input.taxableIncomeCents).toBe(7800000);
    for (const name of ['AC40', 'XAC4', 'Estorno de AC4', 'Subsídio + AC4']) {
      const pending = prepare(year(12, name));
      expect(pending.exemptBreakdown).toBeNull();
      expect(reconcileIncome(row, pending, true)?.unavailable).toBe(2);
    }
  });

  it('mantém escolhas manuais e não inclui automaticamente a previdência do 13º', () => {
    const payroll = year();
    payroll.rubrics[6]!.description = 'SPSM 13º';
    const current = { ...empty, income: { choices: { 1: 'taxable' as const, 2: 'pending' as const }, suggested: new Set<number>() } };
    const next = analyzeGoPayroll(payroll, current);
    expect(next.income.choices).toMatchObject(current.income.choices);
    expect(next.tax.choices[6]).toBeUndefined();
    expect(analyzeGoPayroll(payroll, next)).toEqual(next);
  });

  it('não compensa diferenças opostas de um centavo nem informa restituição com meses ausentes', () => {
    const prefill = prepare(year(6));
    expect(prefill.forecastHistory).toHaveLength(6);
    expect(prefill.forecastHistory?.[0]).toMatchObject({ taxableIncomeCents: 600000, regularCents: 600000 });
    const result = reconcileIncome({ ...row, allowances: 780001, otherExempt: 59999 }, prepare(), true)!;
    expect(result.differences).toBe(2);
    expect(result.items.slice(-2).map(item => item.difference)).toEqual([1, -1]);
    const comparison = reviewForConsultant(row.year, result);
    const snapshot = snapshotFromResult(computeAnnualAdjustment(prefill.input))!;
    const answer = buildTaxChatAnswer({ ...snapshot, comparison, incompleteYear: true, payrollExempt: prefill.exemptBreakdown });
    expect(answer).toContain('2 diferenças');
    expect(answer).toContain('AC4');
    expect(answer).toContain('ano completo');
    expect(answer).not.toMatch(/Restituição prevista|Imposto a pagar previsto/);
    expect(JSON.stringify(comparison)).not.toContain('000.000.000-00');
  });

  it('recusa item 4.3 deslocado', () => {
    expect(() => parseIncomeFiles([pdf.replace('***0,00 3. Diárias e ajudas de custo', '3. Diárias e ajudas de custo ***0,00')])).toThrow();
  });

  it('pede confirmação e descarta o diagnóstico quando a pessoa desmarca a fonte', () => {
    const onReview = vi.fn();
    render(<DocumentComparison row={row} payroll={prepare()} onReview={onReview} />);
    expect(onReview).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onReview).toHaveBeenCalledWith(expect.objectContaining({ year: 2026, partial: false }));
    fireEvent.click(screen.getByRole('checkbox'));
    expect(onReview).toHaveBeenLastCalledWith(null);
  });

  it('classifica proventos e descontos juntos apenas quando solicitado', () => {
    const payroll = year();
    function Panel() {
      const { summary } = useAnnualReview(payroll);
      return <AnnualTaxSummaryPanel payroll={payroll} {...summary} />;
    }
    render(<Panel />);
    expect(screen.getByLabelText(/Tributação do provento: 2 /)).toHaveValue('pending');
    fireEvent.click(screen.getByRole('button', { name: 'Analisar pelo modelo de Goiás' }));
    expect(screen.getByLabelText(/Tributação do provento: 2 /)).toHaveValue('exempt');
    expect(screen.getByText(/já está incluída nesse valor/)).toBeVisible();
  });
});
