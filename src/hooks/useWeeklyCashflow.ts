import { useMemo } from 'react';
import type { Transaction, RecurringTask } from '../shared/types/transaction';
import { todayLocalISO } from '../shared/lib/txDate';
import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { registeredBillPayments } from '../features/recurring/detectedBills';
import { budgetFlowCents, budgetFlowDirection, isIncome as checkIncome } from '../utils/transactionUtils';

export interface WeekBucket {
  label:        string; // e.g. "Sem 1", "Semana 23/06"
  startDate:    string; // ISO YYYY-MM-DD
  endDate:      string;
  incomeCents:  number;
  expenseCents: number; // always positive
  isForecast:   boolean;
}

export interface FutureEvent {
  date:        string; // YYYY-MM-DD
  description: string;
  amountCents: number; // signed — negative = despesa
}

function transactionCivilDay(raw: string | undefined): string | null {
  const day = /^(\d{4}-\d{2}-\d{2})(?:[T ].+)?$/.exec(raw ?? '')?.[1];
  if (!day || (raw !== day && !Number.isFinite(Date.parse(raw ?? '')))) return null;
  const parsed = new Date(`${day}T00:00:00Z`);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0, 10) === day
    ? day
    : null;
}

function addDays(d: Date, n: number): Date {
  const r = new Date(d);
  r.setDate(r.getDate() + n);
  return r;
}

function weekLabel(start: Date): string {
  return `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}`;
}

function startOfWeek(d: Date): Date {
  const day = d.getDay(); // 0=Sun
  const diff = day === 0 ? -6 : 1 - day; // Monday-based
  return addDays(d, diff);
}

/** Is this task due in the given year/month? (handles annual) */
function isDueInMonth(task: RecurringTask, _year: number, month: number): boolean {
  if (!task.active) return false;
  if (task.frequency === 'anual') {
    return task.dueMonth === month;
  }
  return true; // monthly tasks are due every month
}

export interface WeeklyCashflowResult {
  weeks:        WeekBucket[];
  futureEvents: FutureEvent[];
}

export function useWeeklyCashflow(
  transactions: Transaction[],
  recurringTasks: RecurringTask[],
): WeeklyCashflowResult {
  return useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const todayKey = todayLocalISO(today);

    // ── Build 4 historical week buckets (Mon–Sun); a última é a semana corrente ──
    const thisWeekStart = startOfWeek(today);

    const weeks: WeekBucket[] = [];
    for (let w = 3; w >= 0; w--) {
      const start = addDays(thisWeekStart, -w * 7);
      const end   = addDays(start, 6);
      weeks.push({
        label:        weekLabel(start),
        startDate:    todayLocalISO(start),
        endDate:      todayLocalISO(end),
        incomeCents:  0,
        expenseCents: 0,
        isForecast:   false,
      });
    }

    // ── Accumulate real transactions into historical buckets ──
    // `estimated*`: só o que a previsão estima pela média. As contas cadastradas entram
    // pela data de vencimento; ficar também na média cobraria cada uma duas vezes.
    const isRegisteredBill = registeredBillPayments(transactions, recurringTasks, todayKey);
    const estimated = weeks.map(() => ({ income: 0, expense: 0 }));
    for (const tx of transactions) {
      const txDay = transactionCivilDay(tx.date);
      const direction = txDay && txDay <= todayKey ? budgetFlowDirection(tx) : null;
      if (!txDay || !direction) continue;
      const i = weeks.findIndex(w => txDay >= w.startDate && txDay <= w.endDate);
      if (i < 0) continue;
      const cents = budgetFlowCents(tx);
      const scheduled = tx.isRecurring === true || isRegisteredBill(tx);
      if (direction === 'income') {
        weeks[i]!.incomeCents += cents;
        if (!scheduled) estimated[i]!.income += cents;
      } else {
        weeks[i]!.expenseCents += cents;
        if (!scheduled) estimated[i]!.expense += cents;
      }
    }

    // Semana em que só houve estorno de cartão: gasto zero, não negativo.
    for (const bucket of weeks) bucket.expenseCents = Math.max(0, bucket.expenseCents);

    // ── Build 2 forecast week buckets: as próximas 2 semanas ──
    // A semana corrente já é o último bucket histórico (dados reais, parcial). Antes a 1ª
    // previsão repetia a semana corrente e o gráfico mostrava o mesmo rótulo duas vezes.
    const fw1Start = addDays(thisWeekStart, 7);
    const fw1End   = addDays(fw1Start, 6);
    const fw2Start = addDays(fw1Start, 7);
    const fw2End   = addDays(fw2Start, 6);

    // Average historical income/expense per week (last 3 complete weeks as base)
    const complete = estimated.filter((_, i) => weeks[i]!.endDate < todayKey);
    const histCount = complete.length || 1;
    const avgIncome  = Math.round(complete.reduce((s, w) => s + w.income, 0) / histCount);
    const avgExpense = Math.max(0, Math.round(complete.reduce((s, w) => s + w.expense, 0) / histCount));

    const forecastBuckets: WeekBucket[] = [
      {
        label: weekLabel(fw1Start), startDate: todayLocalISO(fw1Start), endDate: todayLocalISO(fw1End),
        incomeCents: avgIncome, expenseCents: avgExpense, isForecast: true,
      },
      {
        label: weekLabel(fw2Start), startDate: todayLocalISO(fw2Start), endDate: todayLocalISO(fw2End),
        incomeCents: avgIncome, expenseCents: avgExpense, isForecast: true,
      },
    ];

    // ── Add recurring tasks into forecast buckets ──
    const futureEvents: FutureEvent[] = [];

    // Check current month + next month for recurring tasks
    const monthsToCheck: Array<{ year: number; month: number }> = [];
    for (let offset = 0; offset <= 1; offset++) {
      const d = new Date(today.getFullYear(), today.getMonth() + offset, 1);
      monthsToCheck.push({ year: d.getFullYear(), month: d.getMonth() + 1 });
    }

    for (const task of recurringTasks) {
      const valueCents = task.value_cents ?? 0;
      if (valueCents === 0) continue;

      for (const { year, month } of monthsToCheck) {
        if (!isDueInMonth(task, year, month)) continue;

        const due = scheduledDueDate(new Date(year, month - 1, 1), task);
        if (!due) continue;
        const dueDateStr = todayLocalISO(due);

        // Only care about future dates (from today onward)
        if (dueDateStr < todayKey) continue;

        // Já registrada (inclusive paga adiantada): não vence de novo, nem entra na previsão.
        if (occurrenceRegistered(task, dueDateStr.slice(0, 7))) continue;

        const isIncome = checkIncome(task.type ?? '');
        const signed   = isIncome ? Number(valueCents) : -Number(valueCents);

        futureEvents.push({
          date:        dueDateStr,
          description: task.description,
          amountCents: signed,
        });

        // Add into forecast bucket
        for (const fb of forecastBuckets) {
          if (dueDateStr >= fb.startDate && dueDateStr <= fb.endDate) {
            if (checkIncome(task.type ?? '')) fb.incomeCents  += Number(valueCents);
            else          fb.expenseCents += Number(valueCents);
            break;
          }
        }
      }
    }

    // Sort future events by date
    futureEvents.sort((a, b) => a.date.localeCompare(b.date));

    return {
      weeks:        [...weeks, ...forecastBuckets],
      futureEvents, // a lista de vencimentos filtra despesas antes de limitar a exibição
    };
  }, [transactions, recurringTasks]);
}
