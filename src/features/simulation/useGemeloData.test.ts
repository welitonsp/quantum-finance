import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { useGemeloData } from './useGemeloData';
import type { RecurringTask } from '../../shared/types/transaction';
import type { Debt } from '../../hooks/useDebts';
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
