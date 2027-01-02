import { CASH_DAYS, weeklyCash } from './weeklyCash';
import { isCardPixBridge, isInvestmentMovement } from '../utils/transactionUtils';
import { registeredBillPayments } from '../features/recurring/detectedBills';
import { nextScheduledAfter, occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { invoiceCompetenciaForDate, invoiceDueDateISO, projectCardInvoices } from './cardProjection';
import type { Transaction, RecurringTask } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

export interface TimelineEvent {
  weekly?: boolean;
  /** 'invoice': fatura de cartão, na data em que o pagamento sai da conta. */
  type: 'recurring' | 'installment' | 'projection' | 'invoice';
  description: string;
  amountCents: Centavos;
  direction: 'in' | 'out';
}

export interface DailyBalance {
  date: string; // YYYY-MM-DD
  balanceCents: Centavos;
  events: TimelineEvent[];
}

export type IncomeScenario = 'pessimistic' | 'median' | 'optimistic';

/** Cartão com as datas da fatura. Só os campos que a linha do tempo usa. */
export interface TimelineCard {
  id: string;
  name?: string;
  closingDay: number;
  dueDay: number;
}

/**
 * Parses YYYY-MM-DD without new Date(string) to avoid timezone issues.
 */
function parseDateParts(dateStr: string): [number, number, number] {
  const parts = dateStr.split('-').map(Number);
  return [parts[0] ?? 0, parts[1] ?? 0, parts[2] ?? 0];
}

/**
 * Formats a YYYY-MM-DD from year, month, day integers.
 */
function formatDate(y: number, m: number, d: number): string {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

/**
 * Adds `days` to a YYYY-MM-DD string using pure arithmetic.
 */
function addDays(dateStr: string, days: number): string {
  const [y, m, d] = parseDateParts(dateStr);
  // Use Date only for arithmetic (no string parsing), safe for DST-free UTC ops:
  const ms = Date.UTC(y, m - 1, d + days);
  const dt = new Date(ms);
  return formatDate(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}



const WINDOW_DAYS = 90;

/** Dias entre duas datas YYYY-MM-DD (b − a), por aritmética UTC. */
function daysBetween(a: string, b: string): number {
  const [ay, am, ad] = parseDateParts(a);
  const [by, bm, bd] = parseDateParts(b);
  return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86_400_000);
}

const normDesc = (d: string | undefined) => (d ?? '').toLowerCase().trim();

/**
 * Médias diárias de receitas e despesas VARIÁVEIS dos últimos 90 dias.
 *
 * Fica de fora o que a projeção já lança como evento datado, para não contar
 * duas vezes: lançamentos gerados por recorrentes (isRecurring ou descrição
 * igual à de uma recorrente ativa), pagamentos das contas cadastradas vistos no
 * extrato (`isRegisteredBill`) e parcelas. Aplicação e resgate de investimento só
 * mudam o dinheiro de lugar. Transferências e pagamentos de
 * fatura não são receita nem despesa (a compra no cartão já conta como gasto).
 * Com menos de 90 dias de histórico, divide pelos dias que existem (mínimo 30).
 */
function computeAvgDailyFlowsCents(
  transactions: Transaction[],
  today: string,
  recurringDescriptions: ReadonlySet<string>,
  scenario: IncomeScenario,
  cardIds: ReadonlySet<string>,
  learn: boolean,
  isRegisteredBill: (tx: Transaction) => boolean,
) {
  const cutoff = addDays(today, -WINDOW_DAYS);

  const cash = Array<number>(CASH_DAYS).fill(0);
  let eligible = learn;
  let income = 0;
  let expense = 0;
  // Com as datas do cartão conhecidas, as compras no cartão saem da conta só no
  // vencimento da fatura: ficam numa média separada por cartão.
  const cardNet = new Map<string, number>();
  let earliest: string | null = null;
  for (const tx of transactions) {
    if (!tx.date || tx.date <= cutoff || tx.date > today) continue;
    if (tx.isDeleted || tx.deletedAt) continue;
    if (tx.type === 'transferencia' || isCardPixBridge(tx) || isInvestmentMovement(tx)) continue;
    if (earliest === null || tx.date < earliest) earliest = tx.date;
    // Pagamento de fatura só fica fora quando as compras da fatura estão lançadas
    // (regra "fatura sem detalhe", lib/invoiceDetail.ts).
    if (tx.paidInvoiceMonth !== undefined && tx.invoiceWithoutDetail !== true) continue;
    if (tx.installmentGroupId) continue;
    if (tx.isRecurring === true || recurringDescriptions.has(normDesc(tx.description)) || isRegisteredBill(tx)) continue;
    const v = Math.abs(tx.value_cents ?? 0);
    const isIn = tx.type === 'entrada' || tx.type === 'receita';
    const isOut = tx.type === 'saida' || tx.type === 'despesa';
    if (tx.cardId && cardIds.has(tx.cardId) && tx.paidInvoiceMonth === undefined) {
      // Estorno no cartão abate a fatura; não é dinheiro entrando na conta.
      if (isIn || isOut) cardNet.set(tx.cardId, (cardNet.get(tx.cardId) ?? 0) + (isOut ? v : -v));
      continue;
    }
    if (isIn) income += v;
    else if (isOut) {
      expense += v;
      if (!eligible) continue;
      if (tx.cardId || tx.paidInvoiceMonth !== undefined || !Number.isSafeInteger(tx.value_cents)) {
        eligible = false;
        continue;
      }
      const i = CASH_DAYS - daysBetween(tx.date,today);
      if (i >= 0 && i < CASH_DAYS) cash[i] = cash[i]! + v;
    }
  }
  if (earliest === null) return { incomeCents: 0, expenseCents: 0, weekly:null, cardExpenseCents: new Map<string,number>() };

  const span = Math.min(WINDOW_DAYS, Math.max(30, daysBetween(earliest, today) + 1));
  const incomeMultiplier: Record<IncomeScenario, number> = { pessimistic: 0.75, median: 1, optimistic: 1.25 };
  const expenseMultiplier: Record<IncomeScenario, number> = { pessimistic: 1.15, median: 1, optimistic: 0.9 };
  const cardExpenseCents = new Map<string, number>();
  for (const [id, net] of cardNet) {
    if (net > 0) cardExpenseCents.set(id, Math.round((net / span) * expenseMultiplier[scenario]));
  }
  const expenseCents = Math.round((expense / span) * expenseMultiplier[scenario]);
  return {
    weekly: eligible ? weeklyCash(cash,expenseCents) : null,
    incomeCents: Math.round((income / span) * incomeMultiplier[scenario]),
    expenseCents,
    cardExpenseCents,
  };
}

/**
 * Finds future installment transactions (unpaid, date > today).
 */
function getFutureInstallments(transactions: Transaction[], today: string): Transaction[] {
  return transactions.filter(tx => {
    if (!tx.date || tx.date <= today) return false;
    if (tx.isDeleted || tx.deletedAt) return false;
    if (!tx.installmentGroupId) return false;
    return true;
  });
}

/**
 * Projects balance day-by-day for the next N days.
 * Combines: current balance + recurring tasks + future installments + income projection.
 * Anti-double-counting: installments are excluded from recurring matching by description.
 *
 * @param params.currentBalanceCents  Current account balance in centavos
 * @param params.transactions         Full transaction list for history + future installments
 * @param params.recurringTasks       Active recurring tasks for projection
 * @param params.today                YYYY-MM-DD base date
 * @param params.daysAhead            Number of days to project (default 90)
 * @param params.incomeScenario       Income scenario (default 'median')
 */
export function computeCashflowTimeline(params: {
  currentBalanceCents: Centavos;
  transactions: Transaction[];
  recurringTasks: RecurringTask[];
  today: string;
  historyComplete?: boolean;
  debtEvents?: readonly { dueDate: string; description: string; cents: Centavos; paymentTransactionIds?: readonly string[] }[] | undefined;
  daysAhead?: number;
  incomeScenario?: IncomeScenario;
  /**
   * Cartões com datas de fechamento e vencimento. Só com saldo de caixa
   * confirmado: aí as compras no cartão saem da conta no vencimento da fatura
   * (faturas em aberto, despesas fixas no cartão e média de compras).
   */
  cards?: readonly TimelineCard[];
}): DailyBalance[] {
  const {
    currentBalanceCents,
    transactions,
    recurringTasks,
    today,
    daysAhead = 90,
    incomeScenario = 'median',
    cards = [],
  } = params;

  const cardById = new Map(cards
    .filter(c => c.id && c.closingDay >= 1 && c.closingDay <= 31 && Number.isInteger(c.dueDay) && c.dueDay >= 1 && c.dueDay <= 31)
    .map(c => [c.id, c] as const));
  const cardLabel = (c: TimelineCard) => `Fatura ${c.name?.trim() || 'do cartão'}`;
  const dueDateFor = (c: TimelineCard, dateISO: string) =>
    invoiceDueDateISO(invoiceCompetenciaForDate(dateISO, c.closingDay), c.closingDay, c.dueDay);
  const endDate = addDays(today, daysAhead + 1); // limite exclusivo, inclui o último dia
  // Saída da fatura por dia de vencimento: uma linha por cartão e por dia.
  const invoiceOutByDate = new Map<string, Map<string, number>>();
  const addInvoiceOut = (c: TimelineCard, date: string, cents: number) => {
    if (cents <= 0 || date <= today || date >= endDate) return;
    const byCard = invoiceOutByDate.get(date) ?? new Map<string, number>();
    byCard.set(c.id, (byCard.get(c.id) ?? 0) + cents);
    invoiceOutByDate.set(date, byCard);
  };

  // Collect future installment descriptions to avoid double-counting with recurring
  // Parcela no cartão já está na fatura futura (vai no vencimento dela).
  const futureInstallments = getFutureInstallments(transactions, today)
    .filter(tx => !(tx.cardId && cardById.has(tx.cardId)));
  const installmentDescriptionsLower = new Set(
    futureInstallments.map(tx => tx.description.toLowerCase().trim()),
  );

  // Build a map: date -> TimelineEvent[] for installments
  const installmentsByDate = new Map<string, TimelineEvent[]>();
  for (const tx of futureInstallments) {
    const events = installmentsByDate.get(tx.date) ?? [];
    const isIn = tx.type === 'entrada' || tx.type === 'receita';
    events.push({
      type:        'installment',
      description: tx.description,
      amountCents: (tx.value_cents ?? 0) as Centavos,
      direction:   isIn ? 'in' : 'out',
    });
    installmentsByDate.set(tx.date, events);
  }

  const linkedPayments = new Set<string>();
  for (const part of params.debtEvents ?? []) {
    if (part.dueDate <= today || part.dueDate >= endDate) continue;
    for (const id of part.paymentTransactionIds ?? []) linkedPayments.add(id);
    const events = installmentsByDate.get(part.dueDate) ?? [];
    events.push({ type: 'installment', direction: 'out', amountCents: part.cents, description: part.description });
    installmentsByDate.set(part.dueDate, events);
  }

  // Filter active recurring tasks, exclude those covered by installments
  const activeTasks = recurringTasks.filter(task => {
    if (task.active === false) return false;
    const descLower = task.description.toLowerCase().trim();
    if (installmentDescriptionsLower.has(descLower)) return false;
    return true;
  });

  // Pre-compute next occurrence dates for each active task starting from today
  // Build map: date -> events
  const recurringEventsByDate = new Map<string, TimelineEvent[]>();

  for (const task of activeTasks) {
    const isIn = task.type === 'entrada' || task.type === 'receita';
    const card = !isIn && task.cardId ? cardById.get(task.cardId) : undefined;
    if (card) {
      // Despesa fixa no cartão: a compra já lançada está na fatura em aberto;
      // as próximas saem da conta no vencimento da fatura delas.
      let occurrence = nextScheduledAfter(task, addDays(today, -1));
      if (occurrence && occurrenceRegistered(task, occurrence.slice(0, 7))) occurrence = nextScheduledAfter(task, occurrence);
      for (let iter = 0; occurrence && occurrence < endDate && iter < 15; iter++) {
        const due = dueDateFor(card, occurrence);
        if (due > today && due < endDate) {
          const events = recurringEventsByDate.get(due) ?? [];
          events.push({
            type:        'recurring',
            description: `${task.description} (no cartão)`,
            amountCents: (task.value_cents ?? 0) as Centavos,
            direction:   'out',
          });
          recurringEventsByDate.set(due, events);
        }
        occurrence = nextScheduledAfter(task, occurrence);
      }
      continue;
    }
    let cursor = today;
    // Conta que espera o «Paguei», venceu neste mês (ou vence hoje) e ainda não foi
    // registrada: continua devida e sai no primeiro dia da projeção.
    if (task.autoPost === false && !isIn && !occurrenceRegistered(task, today.slice(0, 7))) {
      const [y, m] = parseDateParts(today);
      const due = task.frequency === 'anual' && task.dueMonth !== m ? null : scheduledDueDate(new Date(y, m - 1, 1), task);
      if (due && formatDate(due.getFullYear(), due.getMonth() + 1, due.getDate()) <= today) {
        const first = addDays(today, 1);
        const events = recurringEventsByDate.get(first) ?? [];
        events.push({ type: 'recurring', description: task.description, amountCents: (task.value_cents ?? 0) as Centavos, direction: 'out' });
        recurringEventsByDate.set(first, events);
      }
    }
    // Find all occurrences within window
    for (let iter = 0; iter < 15; iter++) { // max 15 occurrences per task (safety)
      const nextDate = nextScheduledAfter(task, cursor);
      if (!nextDate || nextDate >= endDate) break;
      cursor = nextDate;
      // Paga adiantada: já saiu da conta, não sai de novo no vencimento.
      if (occurrenceRegistered(task, nextDate.slice(0, 7))) continue;

      const amountCents = (task.value_cents ?? 0) as Centavos;

      const events = recurringEventsByDate.get(nextDate) ?? [];
      events.push({
        type:        'recurring',
        description: task.description,
        amountCents,
        direction:   isIn ? 'in' : 'out',
      });
      recurringEventsByDate.set(nextDate, events);
    }
  }

  // Compute daily income projection (divided equally per day)
  const recurringDescriptions = new Set(
    recurringTasks.filter(t => t.active !== false).map(t => normDesc(t.description)),
  );
  const registered = registeredBillPayments(transactions, recurringTasks, today);
  const { incomeCents: dailyIncomeCents, expenseCents: dailyExpenseCents, cardExpenseCents, weekly } =
    computeAvgDailyFlowsCents(transactions, today, recurringDescriptions, incomeScenario, new Set(cardById.keys()),
      params.historyComplete === true && params.cards !== undefined && cardById.size === cards.length,
      tx => linkedPayments.has(tx.id) || registered(tx));

  // Faturas em aberto (fechada a vencer, atual e futuras com parcelas),
  // líquidas de pagamentos e estornos, no dia em que vencem.
  for (const card of cardById.values()) {
    const proj = projectCardInvoices({
      cardId: card.id,
      closingDay: card.closingDay,
      dueDay: card.dueDay,
      limitCents: 0 as Centavos,
      transactions,
      referenceDateISO: today,
      paymentCutoff: 'reference-date',
    });
    if (proj.closedDueDateISO) addInvoiceOut(card, proj.closedDueDateISO, proj.closedInvoiceCents);
    addInvoiceOut(card, invoiceDueDateISO(proj.currentCompetencia, card.closingDay, card.dueDay), proj.currentInvoiceCents);
    for (const inv of proj.futureInvoices) {
      addInvoiceOut(card, invoiceDueDateISO(inv.competencia, card.closingDay, card.dueDay), inv.netCents);
    }
    // Compras do dia a dia no cartão (média): cada dia futuro vai para a fatura
    // que o contém e sai da conta no vencimento dela.
    const daily = cardExpenseCents.get(card.id) ?? 0;
    if (daily > 0) {
      for (let i = 1; i <= daysAhead; i++) addInvoiceOut(card, dueDateFor(card, addDays(today, i)), daily);
    }
  }

  // Build the timeline
  const result: DailyBalance[] = [];
  let runningBalance = currentBalanceCents;

  for (let i = 1; i <= daysAhead; i++) {
    const date = addDays(today, i);
    const dayEvents: TimelineEvent[] = [];

    // Add installment events
    const instEvents = installmentsByDate.get(date) ?? [];
    dayEvents.push(...instEvents);

    // Add recurring events
    const recEvents = recurringEventsByDate.get(date) ?? [];
    dayEvents.push(...recEvents);

    // Faturas de cartão que vencem no dia
    for (const [cardId, cents] of invoiceOutByDate.get(date) ?? []) {
      const card = cardById.get(cardId);
      if (!card) continue;
      dayEvents.push({
        type:        'invoice',
        description: cardLabel(card),
        amountCents: cents as Centavos,
        direction:   'out',
      });
    }

    // Add income projection event only if there's projected income
    if (dailyIncomeCents > 0) {
      dayEvents.push({
        type:        'projection',
        description: 'Renda projetada',
        amountCents: dailyIncomeCents as Centavos,
        direction:   'in',
      });
    }

    // Só redistribui semanas inteiras. A fração final mantém a média original.
    const adapt = weekly && i <= daysAhead - daysAhead % 7;
    const expense = adapt ? weekly[(i-1)%7]! : dailyExpenseCents;
    if (expense > 0) {
      dayEvents.push({
        type:        'projection',
        ...(adapt ? { weekly:true } : {}),
        description: adapt ? 'Gastos variáveis pelo dia da semana' : 'Gastos do dia a dia (média)',
        amountCents: expense as Centavos,
        direction:   'out',
      });
    }

    // Compute balance delta for this day
    let delta = 0;
    for (const ev of dayEvents) {
      if (ev.direction === 'in') {
        delta += ev.amountCents;
      } else {
        delta -= ev.amountCents;
      }
    }

    runningBalance = (runningBalance + delta) as Centavos;

    result.push({
      date,
      balanceCents: runningBalance as Centavos,
      events:       dayEvents,
    });
  }

  return result;
}

/**
 * Returns the first date in the timeline where balanceCents < 0, or null if never.
 */
export function firstNegativeDate(timeline: DailyBalance[]): string | null {
  for (const day of timeline) {
    if (day.balanceCents < 0) return day.date;
  }
  return null;
}

export function usesWeeklyCash(timeline: DailyBalance[]): boolean {
  return timeline.some(day => day.events.some(event => event.weekly));
}
