import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useGemeloData } from './useGemeloData';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import type { Debt } from '../../hooks/useDebts';
import type { CreditCardWithMetrics } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';

const cents = (value: number): Centavos => value as Centavos;

function recurringTask(overrides: Partial<RecurringTask>): RecurringTask {
  return {
    id: 'task',
    description: 'Recorrente',
    value: 100,
    value_cents: cents(10_000),
    category: 'Outros',
    dueDay: 5,
    active: true,
    type: 'saida',
    frequency: 'mensal',
    ...overrides,
  };
}

describe('useGemeloData', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('a última cobrança de uma assinatura no cartão entra na fatura futura, sem virar gasto mensal', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 30, 12) });
    const { result } = renderHook(() =>
      useGemeloData({
        recurringTasks: [recurringTask({ cardId: 'c1', dueDay: 31, startDate: '2026-01-31', endDate: '2026-12-31' })],
        debts: [],
        creditCards: [{ id: 'c1', name: 'Cartão', closingDay: 28, dueDay: 5, active: true } as CreditCardWithMetrics],
        transactions: [],
        historicalIncomeCents: cents(0),
        historicalExpenseCents: cents(25_000),
      }),
    );
    expect(result.current.fixedExpensesCents).toBe(0);
    expect(result.current.fixedCashExpensesCents).toBe(0);
    expect(result.current.cardRecurringPayments).toEqual([{ month: 2, paymentCents: 10_000 }]);
    // Ela sai da média histórica, para não continuar sendo cobrada todo mês.
    expect(result.current.discretionaryCents).toBe(15_000);
  });

  it('classifies legacy receita recurring tasks as fixed income', () => {
    const { result } = renderHook(() =>
      useGemeloData({
        recurringTasks: [
          recurringTask({ id: 'salary', type: 'receita', value_cents: cents(500_000) }),
          recurringTask({ id: 'rent', type: 'saida', value_cents: cents(100_000) }),
        ],
        debts: [],
        creditCards: [],
        transactions: [],
        historicalIncomeCents: cents(0),
        historicalExpenseCents: cents(0),
      }),
    );

    expect(result.current.fixedIncomeCents).toBe(500_000);
    expect(result.current.fixedExpensesCents).toBe(100_000);
    expect(result.current.netMonthlyCents).toBe(400_000);
  });

  it('conta nova soma ao gasto; a que já aparece no extrato só troca de lugar', () => {
    vi.useFakeTimers({ now: new Date(2026, 11, 30, 12) });
    const run = (transactions: Transaction[]) => renderHook(() =>
      useGemeloData({
        recurringTasks: [recurringTask({ description: 'Aluguel Aurora', category: 'Moradia', value_cents: cents(50_000), value: 500, startDate: '2027-01-05' })],
        debts: [], creditCards: [], transactions,
        historicalIncomeCents: cents(0), historicalExpenseCents: cents(100_000),
      })).result.current;
    const paid = ['08', '09', '10', '11', '12'].map(month => ({
      id: month, description: 'ALUGUEL AURORA', category: 'Moradia', type: 'saida', source: 'csv', value: 500, value_cents: cents(50_000), date: `2026-${month}-05`,
    }) as Transaction);
    expect([run([]).fixedExpensesCents, run([]).discretionaryCents]).toEqual([50_000, 100_000]);
    expect([run(paid).fixedExpensesCents, run(paid).discretionaryCents]).toEqual([50_000, 50_000]);
  });

  it('deixa de fora o consignado, que já vem descontado do salário', () => {
    const debt = {
      id: 'd1', uid: 'u1', name: 'Empréstimo pessoal', creditor: 'Banco fictício', totalCents: cents(100_000),
      remainingCents: cents(100_000), interestRate: 0, installments: 10, paidInstallments: 0,
      dueDayOfMonth: 5, startDate: '2030-01-01', category: 'emprestimo', active: true,
    } as Debt;
    const { result } = renderHook(() =>
      useGemeloData({
        recurringTasks: [],
        debts: [debt, { ...debt, id: 'd2', name: 'Consignado fictício (rubrica 900010)', remainingCents: cents(50_000) }],
        creditCards: [],
        transactions: [],
        historicalIncomeCents: cents(0),
        historicalExpenseCents: cents(0),
      }),
    );

    expect(result.current.debtPaymentsCents).toBe(10_000);
    expect(result.current.debtPaymentTerms).toEqual([{ paymentCents: 10_000, remainingMonths: 10 }]);
    expect(result.current.sources.activeDebtCount).toBe(1);
  });
});
