import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import DocumentComparison from './DocumentComparison';
import { reconcileIncome } from './tax/reconcileIncome';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';

const row = {
  year: 2025, exercise: 2026, taxable: 100000, official: 1200, withheld: 100,
  privatePension: 0, alimony: 0, allowances: 500, otherExempt: 100, netBonus: 7000,
  bonusWithheld: 90, hasRra: false, health: [], portal: false, healthTotal: 12000,
};
const payroll: PayrollTaxPrefill = {
  input: { calendarYear: 2025, taxableIncomeCents: 100000, officialPensionCents: 1200,
    withholdingCents: 100, privatePensionCents: 0, alimonyCents: 0, healthCents: 45000,
    exclusive: { decimoCents: 9000, decimoWithholdingCents: 90 } },
  ipasgoCents: 12000, missingData: [],
};

describe('Conferência de informe e ficha', () => {
  it('depende da confirmação e do ano certo', () => {
    expect(reconcileIncome(row, payroll, false)).toBeNull();
    expect(reconcileIncome({ ...row, year: 2024 }, payroll, true)).toBeNull();
    expect(reconcileIncome(row, undefined, true)).toBeNull();
  });
  it('exclui outros planos e não compara 13º líquido com bruto', () => {
    const result = reconcileIncome(row, payroll, true)!;
    expect(result.items).toHaveLength(7);
    expect(result).toMatchObject({ differences: 0, unavailable: 0 });
  });
  it('preserva o sinal e não compensa desvios opostos', () => {
    const result = reconcileIncome({ ...row, withheld: 99, bonusWithheld: 91 }, payroll, true)!;
    expect(result.differences).toBe(2);
    expect(result.items.map(i => i.difference)).toEqual([0, 0, -1, 0, 0, 1, 0]);
  });
  it('distingue ausência no portal, ausência na ficha e valor zero', () => {
    expect(reconcileIncome({ ...row, portal: true, healthTotal: null }, payroll, true)?.unavailable).toBe(1);
    expect(reconcileIncome(row, { input: payroll.input, missingData: [] }, true)?.unavailable).toBe(1);
    expect(reconcileIncome({ ...row, healthTotal: 0 }, payroll, true)?.differences).toBe(1);
  });
  it('preserva informe e ficha ao repetir a conferência com divergências', () => {
    const report = { ...row, taxable: 100001, healthTotal: 11999 };
    const sheet = structuredClone(payroll);
    const original = structuredClone({ report, sheet });
    const first = reconcileIncome(report, sheet, true);
    expect(first?.items.map(item => item.difference)).toEqual([1, 0, 0, 0, 0, 0, -1]);
    expect({ report, sheet }).toEqual(original);
    expect(reconcileIncome(report, sheet, false)).toBeNull();
    expect(reconcileIncome(report, sheet, true)).toEqual(first);
    expect({ report, sheet }).toEqual(original);
  });
  it('mostra meses e pendências apenas após confirmação reversível', () => {
    render(<DocumentComparison row={row} payroll={{ ...payroll, monthsToCheck: [2, 12], missingData: ['Fonte a conferir'] }} />);
    expect(screen.queryByRole('status')).toBeNull();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('status')).toHaveTextContent('Conferência parcial');
    expect(screen.getByText(/Meses a conferir/)).toHaveTextContent('02, 12');
    expect(screen.getByText('Fonte a conferir')).toBeVisible();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.queryByRole('status')).toBeNull();
  });
});
