import { nextScheduledAfter, occurrenceRegistered, scheduledDueDate } from './recurringDueDate';
import { parseTxDate } from '../../shared/lib/txDate';
import { useMemo } from 'react';
import Decimal from 'decimal.js';
import { toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type {
  RecurringTask,
  Transaction,
  CreditCardWithMetrics,
} from '../../shared/types/transaction';
import type { Debt } from '../../hooks/useDebts';
import { detectRecurringBills, trackedBills } from '../recurring/detectedBills';
import { isOneOff } from '../../lib/recurringSummary';
import { debtInstallment } from '../../lib/debtMath';
import { projectCardInvoices, futureInvoiceDueMonth, invoiceCompetenciaForDate } from '../../lib/cardProjection';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { isIncome } from '../../utils/transactionUtils';
import type { DebtPaymentTerm, CardInvoicePayment } from './workers/monteCarloWorker';

export interface GemeloDNA {
  fixedIncomeCents: Centavos;
  fixedExpensesCents: Centavos;
  /** Despesas fixas que saem da conta no próprio dia (sem as do cartão). */
  fixedCashExpensesCents: Centavos;
  /**
   * Despesas fixas no cartão ainda não lançadas, no mês em que a fatura delas
   * vence. Seguem o corte e a inflação do cenário; as já lançadas ficam nas faturas.
   */
  cardRecurringPayments: CardInvoicePayment[];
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

/** Mesmo teto de meses do motor de simulação. */
const GEMELO_MAX_MONTHS = 60;

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function useGemeloData(input: Props): GemeloDNA {
  const today = localDateKey();
  const { recurringTasks, debts, creditCards, transactions, historicalIncomeCents, historicalExpenseCents, confirmedCashBasis = false } = input;
  return useMemo(() => gemeloData({
    recurringTasks, debts, creditCards, transactions, historicalIncomeCents, historicalExpenseCents, confirmedCashBasis,
  }, today), [recurringTasks, debts, creditCards, transactions, historicalIncomeCents, historicalExpenseCents, confirmedCashBasis, today]);
}

export function gemeloData({
  recurringTasks,
  debts,
  creditCards,
  transactions,
  historicalExpenseCents,
  confirmedCashBasis = false,
}: Props, today: string): GemeloDNA {
    // A série começa no mês que vem: vale o que estará em vigor nele. Conta que começa em
    // janeiro entra na simulação feita em dezembro; a de uma vez só não vira gasto mensal.
    const now = parseTxDate(today);
    const nextMonth = new Date(now.getFullYear(), now.getMonth() + 1, 1);
    const currentTasks = recurringTasks.filter(t => !isOneOff(t) && scheduledDueDate(nextMonth, t));
    const fixedIncomeCents = currentTasks
      .filter(t => t.active && isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    const fixedExpensesCents = currentTasks
      .filter(t => t.active && !isIncome(t.type ?? '') && t.frequency !== 'anual')
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0) as Centavos;

    // Despesa fixa no cartão: a compra já lançada fica na fatura, com valor
    // fixo (já é devida). As próximas ocorrências entram no mês em que a fatura
    // delas vence e seguem o corte e a inflação do cenário, como as demais fixas.
    const cardById = new Map(creditCards
      .filter(cc => cc.id && cc.closingDay && Number.isInteger(cc.dueDay) && cc.dueDay >= 1 && cc.dueDay <= 31)
      .map(cc => [cc.id, cc] as const));
    const todayMonth = Number(today.slice(0, 4)) * 12 + Number(today.slice(5, 7));
    const monthIndex = (ym: string) => Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - todayMonth;
    const cardRecurringByMonth = new Map<number, number>();
    let fixedCashExpensesCents = fixedExpensesCents as number;
    const yesterdayISO = localDateKey(new Date(Number(today.slice(0, 4)), Number(today.slice(5, 7)) - 1, Number(today.slice(8, 10)) - 1));
    const monthly = new Set(currentTasks);
    // Todas as cadastradas: a última cobrança da que acaba neste mês ainda cai numa fatura futura.
    for (const t of recurringTasks) {
      if (!t.active || !t.cardId || isIncome(t.type ?? '') || t.frequency === 'anual') continue;
      const cc = cardById.get(t.cardId);
      if (!cc) continue; // cartão sem datas conhecidas: continua como fixa comum
      const amount = t.value_cents ?? toCentavos(t.value);
      if (monthly.has(t)) fixedCashExpensesCents -= amount;
      // Primeira ocorrência ainda não lançada (a de hoje conta se o mês não foi gerado).
      let occurrence = nextScheduledAfter(t, yesterdayISO);
      if (occurrence && occurrenceRegistered(t, occurrence.slice(0, 7))) occurrence = nextScheduledAfter(t, occurrence);
      for (let guard = 0; occurrence && guard < GEMELO_MAX_MONTHS + 2; guard++) {
        const competencia = invoiceCompetenciaForDate(occurrence, cc.closingDay);
        const month = Math.max(1, monthIndex(futureInvoiceDueMonth(competencia, cc.closingDay, cc.dueDay)));
        if (month > GEMELO_MAX_MONTHS) break;
        cardRecurringByMonth.set(month, (cardRecurringByMonth.get(month) ?? 0) + amount);
        occurrence = nextScheduledAfter(t, occurrence);
      }
    }
    const cardRecurringPayments = [...cardRecurringByMonth.entries()]
      .sort(([a], [b]) => a - b)
      .map(([month, paymentCents]) => ({ month, paymentCents }));
    const cardTransactions = transactions;

    // Consignado fica fora: a renda daqui é a que cai na conta, já sem a parcela.
    const activeDebts = debts.filter(d => d.active && !isPayrollLoanDebt(d));
    const debtPaymentTerms: DebtPaymentTerm[] = [];
    for (const d of activeDebts) {
      const remainingMonths = Math.max(0, d.installments - d.paidInstallments);
      if (remainingMonths === 0) continue;
      const { totalCents: paymentCents, principalCents } = debtInstallment(d);
      if (paymentCents <= 0) continue;
      // SAC: os juros caem todo mês pelo que foi abatido no mês anterior.
      const monthlyDecreaseCents = d.amortization === 'sac'
        ? new Decimal(principalCents).times(d.interestRate.toString()).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() : 0;
      debtPaymentTerms.push({ paymentCents, remainingMonths, ...(monthlyDecreaseCents > 0 ? { monthlyDecreaseCents } : {}) });
    }
    const debtPaymentsCents = debtPaymentTerms.reduce((sum, term) => sum + term.paymentCents, 0) as Centavos;

    let cardCommittedCents = 0 as Centavos;
    let nearTermCardInvoicesCents = 0 as Centavos;
    let hasUnverifiedClosedInvoices = false;
    let hasUnverifiedPaymentDates = false;
    const cardPaymentsByMonth = new Map<number, number>();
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

    // Só sai da média histórica a conta que já está nela: a em vigor (mesmo a que acaba neste
    // mês) e a cadastrada para começar depois que já aparece no extrato. A nova soma ao gasto.
    const seen = new Set(trackedBills(detectRecurringBills(transactions, today).bills, recurringTasks).values());
    const historicalFixedCents = recurringTasks
      .filter(t => t.active && !isIncome(t.type ?? '') && t.frequency !== 'anual' && !isOneOff(t)
        && (scheduledDueDate(now, t) || (monthly.has(t) && ((t.startDate ?? '') <= today || seen.has(t)))))
      .reduce((sum, t) => sum + (t.value_cents ?? toCentavos(t.value)), 0);

    const discretionaryCents = Math.max(
      0,
      historicalExpenseCents - historicalFixedCents - debtPaymentsCents - cardCommittedCents,
    ) as Centavos;

    return {
      fixedIncomeCents,
      fixedExpensesCents,
      fixedCashExpensesCents: fixedCashExpensesCents as Centavos,
      cardRecurringPayments,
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
}
