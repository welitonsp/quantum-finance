import { useMemo } from 'react';
import { toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type {
  RecurringTask,
  Transaction,
  CreditCardWithMetrics,
} from '../../shared/types/transaction';
import type { Debt } from '../../hooks/useDebts';
import { calcMonthlyPaymentCents } from '../../hooks/useDebts';
import { projectCardInvoices, futureInvoiceDueMonth } from '../../lib/cardProjection';
import { isIncome } from '../../utils/transactionUtils';
import type { DebtPaymentTerm, CardInvoicePayment } from './workers/monteCarloWorker';

export interface GemeloDNA {
  fixedIncomeCents: Centavos;
  fixedExpensesCents: Centavos;
  debtPaymentsCents: Centavos;
  debtPaymentTerms: DebtPaymentTerm[];
  cardCommittedCents: Centavos;
  cardInvoicePayments: CardInvoicePayment[];
  discretionaryCents: Centavos;
  netMonthlyCents: Centavos;
  sources: {
    recurringCount: number;
    activeDebtCount: number;
    cardCount: number;
  };
}

interface Props {
  recurringTasks: RecurringTask[];
  debts: Debt[];
  creditCards: CreditCardWithMetrics[];
  transactions: Transaction[];
  historicalIncomeCents: Centavos;
  historicalExpenseCents: Centavos;
}

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function useGemeloData({
  recurringTasks,
  debts,
  creditCards,
  transactions,
  historicalIncomeCents,
  historicalExpenseCents,
}: Props): GemeloDNA {
  return useMemo(() => {
    const today = localDateKey();

    const fixedIncomeCents = recurringTasks
      .filter(t => t.active && isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    const fixedExpensesCents = recurringTasks
      .filter(t => t.active && !isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    const activeDebts = debts.filter(d => d.active);
    const debtPaymentTerms: DebtPaymentTerm[] = [];
    for (const d of activeDebts) {
      const remainingMonths = Math.max(0, d.installments - d.paidInstallments);
      if (remainingMonths === 0) continue;
      const paymentCents = calcMonthlyPaymentCents(d.remainingCents, d.interestRate, remainingMonths);
      if (paymentCents > 0) debtPaymentTerms.push({ paymentCents, remainingMonths });
    }
    const debtPaymentsCents = debtPaymentTerms.reduce((sum, term) => sum + term.paymentCents, 0) as Centavos;

    let cardCommittedCents = 0 as Centavos;
    const cardPaymentsByMonth = new Map<number, number>();
    const todayMonth = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
    for (const card of creditCards) {
      const limitCents = card.metrics?.limitCents;
      if (!card.id || !limitCents || !card.closingDay) continue;
      const proj = projectCardInvoices({
        cardId: card.id,
        closingDay: card.closingDay,
        limitCents,
        transactions,
        referenceDateISO: today,
      });
      if (proj.futureInvoices.length > 0) {
        const avgFuture = Math.round(proj.committedFutureCents / proj.futureInvoices.length);
        cardCommittedCents = (cardCommittedCents + avgFuture) as Centavos;
        for (const invoice of proj.futureInvoices) {
          const dueMonth = futureInvoiceDueMonth(invoice.competencia, card.closingDay, card.dueDay);
          const month = Number(dueMonth.slice(0, 4)) * 12 + Number(dueMonth.slice(5, 7)) - todayMonth;
          cardPaymentsByMonth.set(month, (cardPaymentsByMonth.get(month) ?? 0) + invoice.netCents);
        }
      }
    }

    const cardInvoicePayments = [...cardPaymentsByMonth.entries()]
      .sort(([a], [b]) => a - b)
      .map(([month, paymentCents]) => ({ month, paymentCents }));

    const netMonthlyCents = (
      fixedIncomeCents - fixedExpensesCents - debtPaymentsCents - cardCommittedCents
    ) as Centavos;

    const discretionaryCents = Math.max(
      0,
      historicalExpenseCents - fixedExpensesCents - debtPaymentsCents - cardCommittedCents,
    ) as Centavos;

    return {
      fixedIncomeCents,
      fixedExpensesCents,
      debtPaymentsCents,
      debtPaymentTerms,
      cardCommittedCents,
      cardInvoicePayments,
      discretionaryCents,
      netMonthlyCents,
      sources: {
        recurringCount: recurringTasks.filter(t => t.active && t.frequency !== 'anual').length,
        activeDebtCount: activeDebts.length,
        cardCount: creditCards.length,
      },
    };
  }, [recurringTasks, debts, creditCards, transactions, historicalIncomeCents, historicalExpenseCents]);
}
