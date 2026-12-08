import { useMemo } from 'react';
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, budgetFlowDirection } from '../utils/transactionUtils';
import { fromCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';

// ─── ViewModel ────────────────────────────────────────────────────────────────

export interface FinancialKPIs {
  totalIncome:      number;
  totalExpense:     number;
  balance:          number;
  burnRate:         number;  // despesa média por dia no mês corrente
  projectedBalance: number;  // saldo estimado no fim do mês
}

// ─── Pure computation (exported for deterministic testing) ────────────────────

/**
 * @param pendingIncomeCents receitas recorrentes que ainda caem no mês e não
 *   estão nos lançamentos (ver `pendingRecurringIncomeCents`). Entram só na
 *   projeção: o resultado do orçamento usa só receitas e despesas registradas.
 */
export function computeKPIs(
  transactions: Transaction[],
  now: Date,
  pendingIncomeCents: Centavos = 0 as Centavos,
): FinancialKPIs {
  let incomeCents = 0;
  let expenseCents = 0;

  for (const tx of transactions) {
    const direction = budgetFlowDirection(tx);
    if (direction === 'income') incomeCents += getTransactionAbsCentavos(tx);
    else if (direction === 'expense') expenseCents += getTransactionAbsCentavos(tx);
  }

  const totalIncome = fromCentavos(incomeCents);
  const totalExpense = fromCentavos(expenseCents);
  const balance = fromCentavos(incomeCents - expenseCents);

  const daysPassed    = Math.max(now.getDate(), 1);                                        // ≥ 1 evita divisão por 0
  const daysInMonth   = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  const daysRemaining = daysInMonth - daysPassed;

  const burnRate         = totalExpense / daysPassed;
  const projectedBalance = balance + fromCentavos(pendingIncomeCents) - burnRate * daysRemaining;

  return { totalIncome, totalExpense, balance, burnRate, projectedBalance };
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * @param transactions Transações do período
 * @param now Data de referência — injectável para testes. Default: new Date()
 * @param pendingIncomeCents Receitas recorrentes ainda por cair no mês (projeção)
 */
export function useFinancialKPIs(
  transactions: Transaction[],
  now?: Date,
  pendingIncomeCents: Centavos = 0 as Centavos,
): FinancialKPIs {
  return useMemo(
    () => computeKPIs(transactions, now ?? new Date(), pendingIncomeCents),
    [transactions, now, pendingIncomeCents],
  );
}
