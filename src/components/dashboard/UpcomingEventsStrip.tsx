import { useMemo, type JSX } from 'react';
import { CalendarClock, CreditCard, Wallet } from 'lucide-react';

import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import type { RecurringTask, CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense, isIncome, isInvoicePayment } from '../../utils/transactionUtils';
import { invoiceCompetenciaForDate } from '../../lib/cardProjection';
import { recurringDueDate } from '../../features/simulation/recurringDueDate';

interface Props {
  recurringTasks: RecurringTask[];
  recurringEventsStatus?: 'ready' | 'loading' | 'unavailable';
  creditCards: CreditCardWithMetrics[];
  transactions: Transaction[];
  cardEventsStatus?: 'ready' | 'dates-only' | 'loading' | 'unavailable';
  currentMonth: number; // 1–12
  currentYear: number;
  /** YYYY-MM-DD, injected for testability; defaults to real today */
  today?: string;
}

type EventKind = 'recurring' | 'card-closing' | 'card-due';

interface UpcomingEvent {
  id: string;
  kind: EventKind;
  label: string;
  valueCents: Centavos | null;
  daysFromNow: number; // 0..7
}

const KIND_CFG = {
  recurring: { Icon: CalendarClock, border: 'border-amber-500/30', bg: 'bg-amber-500/5', icon: 'text-amber-400', label: 'Recorrente' },
  'card-closing': { Icon: CreditCard, border: 'border-quantum-border', bg: 'bg-quantum-bgSecondary', icon: 'text-quantum-fgMuted', label: 'Fechamento' },
  'card-due': { Icon: Wallet, border: 'border-red-500/30', bg: 'bg-red-500/5', icon: 'text-red-400', label: 'Vencimento' },
} as const;

function daysInMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function dateForDay(year: number, monthOneBased: number, day: number): Date {
  return new Date(year, monthOneBased - 1, Math.min(day, daysInMonth(year, monthOneBased)));
}

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function nextMonthlyOccurrence(todayDate: Date, dueDay: number): Date {
  const thisMonth = todayDate.getMonth() + 1;
  const candidate = dateForDay(todayDate.getFullYear(), thisMonth, dueDay);
  if (candidate >= todayDate) return candidate;
  return dateForDay(todayDate.getFullYear(), thisMonth + 1, dueDay);
}

function nextRecurringOccurrence(today: Date, task: RecurringTask): Date {
  const year = today.getFullYear();
  const annual = task.frequency === 'anual';
  const monthIndex = annual ? (task.dueMonth ?? 1) - 1 : today.getMonth();
  const due = (y: number, m: number) =>
    recurringDueDate(new Date(y, m, 1), task.dueDay, task.businessDayRule);
  const candidate = due(year, monthIndex);
  if (candidate >= today) return candidate;
  return annual ? due(year + 1, monthIndex) : due(year, monthIndex + 1);
}

function relLabel(d: number): string {
  if (d === 0) return 'Hoje';
  if (d === 1) return 'Amanhã';
  return `em ${d} dias`;
}

function dueInvoiceCompetencia(dueDate: Date, closingDay: number): string {
  const dueMonth = dueDate.getMonth() + 1;
  const closingDate = dueDate.getDate() > closingDay
    ? dateForDay(dueDate.getFullYear(), dueMonth, closingDay)
    : dateForDay(dueDate.getFullYear(), dueMonth - 1, closingDay);
  const lastDayInInvoice = new Date(closingDate.getFullYear(), closingDate.getMonth(), closingDate.getDate() - 1);
  return invoiceCompetenciaForDate(localDateKey(lastDayInInvoice), closingDay);
}

function invoiceAmountForCompetencia(
  transactions: Transaction[],
  cardId: string,
  closingDay: number,
  competencia: string,
): Centavos {
  let chargesCents = 0;
  let paymentsCents = 0;
  for (const tx of transactions) {
    if (tx.cardId !== cardId || tx.isDeleted === true || tx.deletedAt) continue;
    const cents = getTransactionAbsCentavos(tx);
    if (isInvoicePayment(tx)) {
      if (tx.paidInvoiceMonth === competencia) paymentsCents += cents;
      continue;
    }
    if (!isExpense(tx.type)) continue;
    const txDate = String(tx.date ?? tx.createdAt ?? '').slice(0, 10);
    if (!txDate) continue;
    if (invoiceCompetenciaForDate(txDate, closingDay) === competencia) chargesCents += cents;
  }
  return Math.max(0, chargesCents - paymentsCents) as Centavos;
}

export function UpcomingEventsStrip({
  recurringTasks,
  recurringEventsStatus = 'ready',
  creditCards,
  transactions,
  cardEventsStatus = 'ready',
  today,
}: Props): JSX.Element | null {
  const datesOnly = cardEventsStatus === 'dates-only';
  const cardsConfirmed = cardEventsStatus === 'ready' || datesOnly;
  const events = useMemo<UpcomingEvent[]>(() => {
    const todayDate = today
      ? (() => {
          const [y = 0, m = 0, d = 0] = today.split('-').map(Number) as [number, number, number];
          return new Date(y, m - 1, d);
        })()
      : (() => {
          const n = new Date();
          return new Date(n.getFullYear(), n.getMonth(), n.getDate());
        })();

    const daysDiff = (target: Date): number =>
      Math.round((target.getTime() - todayDate.getTime()) / 86_400_000);

    const result: UpcomingEvent[] = [];

    // ── Recurring tasks ──────────────────────────────────────────────────────
    for (const t of recurringEventsStatus === 'ready' ? recurringTasks : []) {
      if (!t.active) continue;
      if (isIncome(t.type ?? '')) continue;

      const dueDate = nextRecurringOccurrence(todayDate, t);
      if (t.lastExecutedMonth === monthKey(dueDate)) continue;

      const days = daysDiff(dueDate);
      if (days < 0 || days > 7) continue;

      const valueCents = t.value_cents ?? toCentavos(t.value);
      result.push({
        id: `rec-${t.id}`,
        kind: 'recurring',
        label: t.description,
        valueCents,
        daysFromNow: days,
      });
    }

    // ── Credit cards ─────────────────────────────────────────────────────────
    for (const card of cardsConfirmed ? creditCards : []) {
      if (!card.active) continue;
      const faturaCents = datesOnly ? null : card.metrics.faturaCents;

      // Closing day
      const closingDate = nextMonthlyOccurrence(todayDate, card.closingDay);
      const closingDays = daysDiff(closingDate);
      if (faturaCents !== 0 && closingDays >= 0 && closingDays <= 7) {
        result.push({
          id: `close-${card.id}`,
          kind: 'card-closing',
          label: card.name,
          valueCents: faturaCents,
          daysFromNow: closingDays,
        });
      }

      // Due day
      const dueDate = nextMonthlyOccurrence(todayDate, card.dueDay);
      const dueDays = daysDiff(dueDate);
      const dueInvoiceCents = datesOnly ? null : invoiceAmountForCompetencia(
        transactions,
        card.id,
        card.closingDay,
        dueInvoiceCompetencia(dueDate, card.closingDay),
      );
      if (dueInvoiceCents !== 0 && dueDays >= 0 && dueDays <= 7) {
        result.push({
          id: `due-${card.id}`,
          kind: 'card-due',
          label: card.name,
          valueCents: dueInvoiceCents,
          daysFromNow: dueDays,
        });
      }
    }

    result.sort((a, b) => a.daysFromNow - b.daysFromNow);
    return result;
  }, [recurringTasks, recurringEventsStatus, creditCards, transactions, today, datesOnly, cardsConfirmed]);
  const cardNotice = cardEventsStatus === 'loading' ? 'Carregando cartões para conferir as faturas.'
    : cardEventsStatus === 'unavailable' ? 'Não foi possível confirmar os cartões.'
      : datesOnly && events.some(event => event.kind !== 'recurring')
        ? 'Valores das faturas não confirmados. As datas são as cadastradas no cartão.'
        : null;

  const recurringNotice = recurringEventsStatus === 'loading' ? 'Carregando recorrências para a agenda.'
    : recurringEventsStatus === 'unavailable' ? 'Não foi possível confirmar as recorrências da agenda.'
      : null;
  const coverageNotice = [recurringNotice, cardNotice].filter(Boolean).join(' ');

  if (events.length === 0 && !coverageNotice) return null;

  return (
    <section aria-label="Próximos 7 dias" className="space-y-2">
      <p className="text-[11px] font-semibold text-quantum-fgMuted px-0.5">
        Próximos 7 dias
      </p>
      {coverageNotice && <p role="status" className="text-xs text-quantum-fgMuted px-0.5">{coverageNotice}</p>}
      <div className="flex gap-2 overflow-x-auto pb-1 -mx-0.5 px-0.5">
        {events.map(ev => {
          const cfg = KIND_CFG[ev.kind];
          return (
            <div
              key={ev.id}
              className={`flex-none rounded-xl border px-3 py-2 min-w-[140px] ${cfg.border} ${cfg.bg}`}
            >
              <div className="flex items-center gap-1.5 mb-1">
                <cfg.Icon className={`h-3 w-3 ${cfg.icon}`} />
                <span className={`text-[11px] font-semibold ${cfg.icon}`}>{ev.valueCents === null ? (ev.kind === 'card-due' ? 'Dia de vencimento' : 'Dia de fechamento') : cfg.label}</span>
                <span className="ml-auto text-[11px] text-quantum-fgMuted font-medium">{relLabel(ev.daysFromNow)}</span>
              </div>
              <p className="text-xs font-semibold text-quantum-fg truncate">{ev.label}</p>
              {ev.valueCents !== null && ev.valueCents > 0 && (
                <p className={`text-[11px] font-semibold ${cfg.icon}`}>{formatBRL(ev.valueCents)}</p>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
