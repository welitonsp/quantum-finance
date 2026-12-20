import { scheduledDueDate } from './recurringDueDate';
import { parseTxDate } from '../../shared/lib/txDate';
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
  nearTermCardInvoicesCents: Centavos;
  hasUnverifiedClosedInvoices: boolean;
  hasUnverifiedPaymentDates: boolean;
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
  confirmedCashBasis?: boolean;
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
  confirmedCashBasis = false,
}: Props): GemeloDNA {
  const today = localDateKey();
  return useMemo(() => {
    const currentTasks = recurringTasks.filter(t => scheduledDueDate(parseTxDate(today), t));
    const fixedIncomeCents = currentTasks
      .filter(t => t.active && isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    const fixedExpensesCents = currentTasks
      .filter(t => t.active && !isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    // Despesa fixa no cartão já entra todo mês em fixedExpensesCents. As compras
    // que ela gerou na fatura não podem entrar de novo como pagamento de fatura.
    const normDesc = (d: string) => d.trim().toLowerCase();
    const cardRecurringKeys = new Set(currentTasks
      .filter(t => t.active && t.cardId && !isIncome(t.type ?? '') && t.frequency !== 'anual')
      .map(t => `${t.cardId}|${normDesc(t.description)}`));
    const cardTransactions = cardRecurringKeys.size === 0 ? transactions : transactions.filter(tx =>
      !(tx.isRecurring === true && tx.cardId && !tx.paidInvoiceMonth
        && cardRecurringKeys.has(`${tx.cardId}|${normDesc(tx.description)}`)));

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
    let nearTermCardInvoicesCents = 0 as Centavos;
    let hasUnverifiedClosedInvoices = false;
    let hasUnverifiedPaymentDates = false;
    const cardPaymentsByMonth = new Map<number, number>();
    const todayMonth = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
    const addInvoice = (competencia: string, amount: number, closingDay: number, dueDay: number) => {
      if (amount <= 0) return;
      const dueMonth = futureInvoiceDueMonth(competencia, closingDay, dueDay);
      // A série começa em Hoje; compromissos restantes deste mês entram
      // uma única vez no primeiro ponto futuro, não no saldo observado.
      const month = Math.max(1, Number(dueMonth.slice(0, 4)) * 12 + Number(dueMonth.slice(5, 7)) - todayMonth);
      cardPaymentsByMonth.set(month, (cardPaymentsByMonth.get(month) ?? 0) + amount);
    };
    for (const card of creditCards) {
      if (!card.id || !card.closingDay) continue;
      // O limite afeta o crédito disponível, não os valores já lançados.
      const limitCents = card.metrics?.limitCents ?? (0 as Centavos);
      const validDue = Number.isInteger(card.dueDay) && card.dueDay >= 1 && card.dueDay <= 31;
      const proj = projectCardInvoices({
        cardId: card.id,
        closingDay: card.closingDay,
        limitCents,
        transactions: cardTransactions,
        referenceDateISO: today,
        paymentCutoff: 'reference-date',
        ...(validDue ? { dueDay: card.dueDay } : {}),
      });
      hasUnverifiedPaymentDates ||= proj.hasUnverifiedPaymentDates === true;
      nearTermCardInvoicesCents = (nearTermCardInvoicesCents + proj.currentInvoiceCents + proj.closedInvoiceCents) as Centavos;
      // Saldo local antigo não comprova atraso no emissor: pagamentos externos
      // podem não estar vinculados. Não converter em obrigação automaticamente.
      hasUnverifiedClosedInvoices ||= proj.invoicePaymentOptions.some(option =>
        option.competencia !== proj.currentCompetencia
        && !(option.competencia === proj.closedCompetencia && proj.closedInvoiceCents > 0),
      );
      if (confirmedCashBasis) {
        addInvoice(proj.currentCompetencia, proj.currentInvoiceCents, card.closingDay, card.dueDay);
        addInvoice(proj.closedCompetencia, proj.closedInvoiceCents, card.closingDay, card.dueDay);
      }
      if (proj.futureInvoices.length > 0) {
        const avgFuture = Math.round(proj.committedFutureCents / proj.futureInvoices.length);
        cardCommittedCents = (cardCommittedCents + avgFuture) as Centavos;
        for (const invoice of proj.futureInvoices) {
          addInvoice(invoice.competencia, invoice.netCents, card.closingDay, card.dueDay);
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
      nearTermCardInvoicesCents,
      hasUnverifiedClosedInvoices,
      hasUnverifiedPaymentDates,
      discretionaryCents,
      netMonthlyCents,
      sources: {
        recurringCount: currentTasks.filter(t => t.active && t.frequency !== 'anual').length,
        activeDebtCount: activeDebts.length,
        cardCount: creditCards.length,
      },
    };
  }, [recurringTasks, debts, creditCards, transactions, historicalIncomeCents, historicalExpenseCents, confirmedCashBasis, today]);
}
