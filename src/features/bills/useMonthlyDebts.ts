import { useMemo } from 'react';
import type { Debt } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { CreditCard, RecurringTask, Transaction } from '../../shared/types/transaction';
import type { Bill } from './bills';
import { buildMonthlyDebts, type MonthlyDebts } from './monthlyDebt';

export interface DebtSources {
  /** 'ready' só com histórico inteiro, contas, dívidas e cartões confirmados. */
  status: 'loading' | 'ready' | 'unavailable';
  tasks: RecurringTask[];
  debts: Debt[];
  cards: CreditCard[];
  transactions: Transaction[];
}

/** Total de cada mês, ou o motivo de não haver total. Soma incompleta nunca é mostrada. */
export function useMonthlyDebts(
  bills: readonly Bill[], billsLoading: boolean, billsFailed: boolean, sources: DebtSources | undefined, hiddenKeys: readonly string[],
): { status: DebtSources['status']; debts: MonthlyDebts | null } {
  const today = todayLocalISO();
  const status = billsFailed || sources?.status === 'unavailable' ? 'unavailable'
    : billsLoading || sources?.status !== 'ready' ? 'loading' : 'ready';
  const debts = useMemo(
    () => (status === 'ready' && sources ? buildMonthlyDebts({ today, bills, ...sources, hiddenKeys }) : null),
    [status, sources, bills, hiddenKeys, today],
  );
  return { status, debts };
}
