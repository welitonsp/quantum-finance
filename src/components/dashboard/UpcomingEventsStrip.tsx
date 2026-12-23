import { useMemo, type JSX } from 'react';
import { Banknote, CalendarClock, CreditCard, Wallet } from 'lucide-react';

import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import type { RecurringTask, CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense, isIncome } from '../../utils/transactionUtils';
import { hasPaymentDateThrough, invoiceCompetenciaForDate, isExplicitCardCreditLine } from '../../lib/cardProjection';
import { cardDateForDay, nextCardMonthlyDate } from '../../lib/cardCalendar';
import type { PayrollPayment } from '../../features/remuneracao/payrollReference';
import { nextPendingRecurringDueDate } from '../../features/simulation/recurringDueDate';

interface Props {
  className?: string;
  recurringTasks: RecurringTask[];
  recurringEventsStatus?: 'ready' | 'loading' | 'unavailable';
  creditCards: CreditCardWithMetrics[];
  cardsWithUnconfirmedPayment?: ReadonlySet<string>;
  transactions: Transaction[];
  cardEventsStatus?: 'ready' | 'dates-only' | 'loading' | 'unavailable';
  currentMonth: number; // 1–12
  currentYear: number;
  /** YYYY-MM-DD, injected for testability; defaults to real today */
  today?: string;
  onOpenSource?: (page: 'recurring' | 'contas-a-pagar' | 'cards' | 'remuneracao') => void;
  /** Pagamento previsto pela última folha salva. Só informa: não entra em conta nenhuma. */
  payrollPayments?: readonly PayrollPayment[];
  /** Quantos eventos mostrar; o resto fica no calendário (`onSeeAll`). */
  limit?: number;
  onSeeAll?: () => void;
}

type EventKind = 'recurring' | 'card-closing' | 'card-due' | 'payroll';

interface UpcomingEvent {
  id: string;
  kind: EventKind;
  label: string;
  /** Conta que espera confirmação de pagamento. */
  manual?: boolean;
  valueCents: Centavos | null;
  daysFromNow: number; // 0..7
  /** Dia e mês do evento, só para exibição no bloco de data. */
  day: number;
  month: number; // 0–11
}

const KIND_CFG = {
  recurring: { Icon: CalendarClock, token: 'bg-quantum-goldDim text-[var(--q-badge-warning-fg)]', tone: 'text-[var(--q-badge-warning-fg)]', label: 'Recorrente' },
  'card-closing': { Icon: CreditCard, token: 'bg-quantum-bgSecondary text-quantum-fgMuted', tone: 'text-quantum-fgMuted', label: 'Fechamento' },
  'card-due': { Icon: Wallet, token: 'bg-quantum-redDim text-[var(--q-badge-danger-fg)]', tone: 'text-[var(--q-badge-danger-fg)]', label: 'Vencimento' },
  payroll: { Icon: Banknote, token: 'bg-quantum-bgSecondary text-quantum-fgMuted', tone: 'text-quantum-fgMuted', label: 'Salário previsto' },
} as const;

const BILL_SOURCE = { page: 'contas-a-pagar', name: 'Contas a pagar' } as const;
const SOURCE = {
  recurring: { page: 'recurring', name: 'Despesas Fixas' },
  'card-closing': { page: 'cards', name: 'Cartões' },
  'card-due': { page: 'cards', name: 'Cartões' },
  payroll: { page: 'remuneracao', name: 'Remuneração' },
} as const;

const NO_PAYMENTS: readonly PayrollPayment[] = [];

const MONTH_SHORT = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'] as const;

function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function relLabel(d: number): string {
  if (d === 0) return 'Hoje';
  if (d === 1) return 'Amanhã';
  return `em ${d} dias`;
}

function dueInvoiceCompetencia(dueDate: Date, closingDay: number, dueDay: number): string {
  const dueMonth = dueDate.getMonth() + 1;
  // O dia efetivo pode coincidir com o fechamento em meses curtos.
  // A ordem dos ciclos usa os dias cadastrados, como closedInvoiceDueDate.
  const closingDate = dueDay > closingDay
    ? cardDateForDay(dueDate.getFullYear(), dueMonth, closingDay)
    : cardDateForDay(dueDate.getFullYear(), dueMonth - 1, closingDay);
  const lastDayInInvoice = new Date(closingDate.getFullYear(), closingDate.getMonth(), closingDate.getDate() - 1);
  return invoiceCompetenciaForDate(localDateKey(lastDayInInvoice), closingDay);
}

function invoiceAmountForCompetencia(
  transactions: Transaction[],
  cardId: string,
  closingDay: number,
  competencia: string,
  todayISO: string,
): Centavos | null {
  let chargesCents = 0;
  let creditsCents = 0;
  let paymentsCents = 0;
  for (const tx of transactions) {
    if (tx.cardId !== cardId || tx.isDeleted === true || tx.deletedAt) continue;
    const cents = getTransactionAbsCentavos(tx);
    // Aqui é a conta da fatura: pagamento ligado é sempre pagamento, com ou
    // sem compras lançadas (a regra "fatura sem detalhe" só vale para gastos).
    if (tx.paidInvoiceMonth !== undefined) {
      if (tx.paidInvoiceMonth === competencia && cents > 0) {
        if (!hasPaymentDateThrough(tx.date, todayISO)) return null;
        paymentsCents += cents;
      }
      continue;
    }
    const txDate = String(tx.date ?? tx.createdAt ?? '').slice(0, 10);
    if (!txDate) continue;
    // Mesma regra de projectCardInvoices: estorno no cartão abate a fatura da data.
    if (isIncome(tx.type)) {
      if (isExplicitCardCreditLine(tx.description) && invoiceCompetenciaForDate(txDate, closingDay) === competencia) creditsCents += cents;
      continue;
    }
    if (!isExpense(tx.type)) continue;
    if (invoiceCompetenciaForDate(txDate, closingDay) === competencia) chargesCents += cents;
  }
  return Math.max(0, chargesCents - creditsCents - paymentsCents) as Centavos;
}

export function UpcomingEventsStrip({
  className = '',
  recurringTasks,
  recurringEventsStatus = 'ready',
  creditCards,
  cardsWithUnconfirmedPayment,
  transactions,
  cardEventsStatus = 'ready',
  today,
  onOpenSource,
  limit = Infinity,
  onSeeAll,
  payrollPayments = NO_PAYMENTS,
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

    const todayISO = localDateKey(todayDate);
    const daysDiff = (target: Date): number =>
      Math.round((target.getTime() - todayDate.getTime()) / 86_400_000);

    const result: UpcomingEvent[] = [];

    // ── Recurring tasks ──────────────────────────────────────────────────────
    for (const t of recurringEventsStatus === 'ready' ? recurringTasks : []) {
      if (!t.active) continue;
      if (isIncome(t.type ?? '')) continue;

      const dueDate = nextPendingRecurringDueDate(todayDate, t);
      if (!dueDate) continue;

      const days = daysDiff(dueDate);
      if (days < 0 || days > 7) continue;

      const valueCents = t.value_cents ?? toCentavos(t.value);
      result.push({
        id: `rec-${t.id}`,
        kind: 'recurring',
        label: t.description,
        manual: t.autoPost === false,
        valueCents,
        daysFromNow: days,
        day: dueDate.getDate(),
        month: dueDate.getMonth(),
      });
    }

    // ── Credit cards ─────────────────────────────────────────────────────────
    for (const card of cardsConfirmed ? creditCards : []) {
      if (!card.active) continue;
      const faturaCents = datesOnly || cardsWithUnconfirmedPayment?.has(card.id) ? null : card.metrics.faturaCents;

      // Closing day
      const closingDate = nextCardMonthlyDate(todayDate, card.closingDay);
      const closingDays = daysDiff(closingDate);
      if (faturaCents !== 0 && closingDays >= 0 && closingDays <= 7) {
        result.push({
          id: `close-${card.id}`,
          kind: 'card-closing',
          label: card.name,
          valueCents: faturaCents,
          daysFromNow: closingDays,
          day: closingDate.getDate(),
          month: closingDate.getMonth(),
        });
      }

      // Due day
      const dueDate = nextCardMonthlyDate(todayDate, card.dueDay);
      const dueDays = daysDiff(dueDate);
      if (dueDays < 0 || dueDays > 7) continue;
      const dueInvoiceCents = datesOnly ? null : invoiceAmountForCompetencia(
        transactions,
        card.id,
        card.closingDay,
        dueInvoiceCompetencia(dueDate, card.closingDay, card.dueDay),
        todayISO,
      );
      if (dueInvoiceCents !== 0) {
        result.push({
          id: `due-${card.id}`,
          kind: 'card-due',
          label: card.name,
          valueCents: dueInvoiceCents,
          daysFromNow: dueDays,
          day: dueDate.getDate(),
          month: dueDate.getMonth(),
        });
      }
    }

    // ── Folha salva (referência, sem somar a nada) ───────────────────────────
    for (const payment of payrollPayments) {
      const [y = 0, m = 0, d = 0] = payment.date.split('-').map(Number);
      const days = daysDiff(new Date(y, m - 1, d));
      if (days < 0 || days > 7) continue;
      result.push({
        id: `payroll-${payment.source}`,
        kind: 'payroll',
        label: payment.label,
        valueCents: payment.net,
        daysFromNow: days,
        day: d,
        month: m - 1,
      });
    }

    result.sort((a, b) => a.daysFromNow - b.daysFromNow);
    return result;
  }, [recurringTasks, recurringEventsStatus, creditCards, cardsWithUnconfirmedPayment, transactions, today, datesOnly, cardsConfirmed, payrollPayments]);
  const cardNotice = cardEventsStatus === 'loading' ? 'Carregando cartões para conferir as faturas.'
    : cardEventsStatus === 'unavailable' ? 'Não foi possível confirmar os cartões.'
      : events.some(event => event.valueCents === null && event.kind !== 'recurring')
        ? 'Valores das faturas não confirmados. As datas são as cadastradas no cartão.'
        : null;

  const recurringNotice = recurringEventsStatus === 'loading' ? 'Carregando recorrências para a agenda.'
    : recurringEventsStatus === 'unavailable' ? 'Não foi possível confirmar as recorrências da agenda.'
      : null;
  const coverageNotice = [recurringNotice, cardNotice].filter(Boolean).join(' ');

  if (events.length === 0 && !coverageNotice) return null;

  return (
    <section aria-label="Próximos 7 dias" className={`rounded-xl border border-quantum-border bg-quantum-card px-4 pb-1 pt-4 sm:px-5 ${className}`}>
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-quantum-fg">Próximos 7 dias</h2>
        {onSeeAll && (
          <button type="button" onClick={onSeeAll} className="-my-3 min-h-11 shrink-0 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
            {events.length > limit ? `Ver mais ${events.length - limit} no calendário` : 'Ver calendário'}
          </button>
        )}
      </div>
      {coverageNotice && <p role="status" className="mt-1 text-[13px] text-quantum-fgMuted">{coverageNotice}</p>}
      <ul className="mt-3 grid grid-cols-[repeat(auto-fit,minmax(min(100%,19rem),1fr))] gap-x-5">
        {events.slice(0, limit).map(ev => {
          const cfg = KIND_CFG[ev.kind];
          const source = ev.manual ? BILL_SOURCE : SOURCE[ev.kind];
          return (
            <li
              key={ev.id}
              className="flex min-h-[60px] min-w-0 items-center gap-3 border-t border-quantum-border py-2 first:border-t-0"
            >
              <div className="grid h-[42px] w-[42px] flex-none place-content-center rounded-[10px] border border-quantum-border bg-quantum-bgSecondary text-center leading-none text-quantum-fg">
                <span className="text-[15px] font-semibold tabular-nums">{ev.day}</span>
                <span className="mt-0.5 text-xs font-medium text-quantum-fgMuted">{MONTH_SHORT[ev.month]}</span>
              </div>
              <div className="min-w-0 flex-1">
                {onOpenSource ? (
                  <button type="button"
                    aria-label={`${ev.label} · ${cfg.label} · conferir em ${source.name}`}
                    onClick={() => onOpenSource(source.page)}
                    className="-my-2.5 min-h-11 rounded text-left text-sm font-medium text-quantum-fg [overflow-wrap:anywhere] hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
                    {ev.label}
                  </button>
                ) : <p className="text-[13px] font-semibold text-quantum-fg [overflow-wrap:anywhere]">{ev.label}</p>}
                <p className="mt-0.5 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[12px] text-quantum-fgMuted">
                  <span className={`inline-grid h-4 w-4 place-items-center rounded ${cfg.token}`}>
                    <cfg.Icon className="h-3 w-3" aria-hidden="true" />
                  </span>
                  <span className={`font-semibold ${cfg.tone}`}>{ev.manual ? 'Conta a pagar' : ev.valueCents === null ? (ev.kind === 'card-due' ? 'Dia de vencimento' : 'Dia de fechamento') : cfg.label}</span>
                  <span aria-hidden="true">·</span>
                  <span>{relLabel(ev.daysFromNow)}</span>
                </p>
              </div>
              {ev.valueCents !== null && ev.valueCents > 0 && (
                <p className="max-w-[45%] text-right font-mono text-[13px] [overflow-wrap:anywhere] font-semibold tabular-nums text-quantum-fg">{formatBRL(ev.valueCents)}</p>
              )}
            </li>
          );
        })}
      </ul>
      {events.some(event => event.kind === 'payroll') && (
        <p className="border-t border-quantum-border py-2 text-xs text-quantum-fgMuted">
          Salário previsto: líquido da última folha salva, só como referência. Não entra no saldo nem em Posso gastar hoje.
        </p>
      )}
    </section>
  );
}
