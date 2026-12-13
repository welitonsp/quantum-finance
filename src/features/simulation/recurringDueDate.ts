import type { BusinessDayRule, RecurringTask } from '../../shared/types/transaction';
import { todayLocalISO } from '../../shared/lib/txDate';

// Mirror the versioned Supabase calendar in 20261128000030_recorrente_conta_dia_util.sql.
// Civil local dates; national fixed holidays and banking movable holidays only.
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(year, Math.floor(n / 31) - 1, n % 31 + 1);
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

const FIXED_HOLIDAYS = new Set(['1-1', '4-21', '5-1', '9-7', '10-12', '11-2', '11-15', '12-25']);

function isBusinessDay(date: Date): boolean {
  if (date.getDay() === 0 || date.getDay() === 6) return false;
  const year = date.getFullYear();
  const key = (date.getMonth() + 1) + '-' + date.getDate();
  if (FIXED_HOLIDAYS.has(key) || (key === '11-20' && year >= 2024)) return false;
  const sunday = easter(year);
  return ![-48, -47, -2, 60].some(offset => addDays(sunday, offset).getTime() === date.getTime());
}

/** Clamp to month end, then adjust within the same competence (modified following/preceding). */
export function recurringDueDate(month: Date, dueDay: number, rule?: BusinessDayRule): Date {
  const year = month.getFullYear();
  const monthIndex = month.getMonth();
  const lastDay = new Date(year, monthIndex + 1, 0).getDate();
  const due = new Date(year, monthIndex, Math.min(dueDay, lastDay));
  if (rule !== 'antecipar' && rule !== 'postergar') return due;
  if (!Number.isFinite(due.getTime()) || isBusinessDay(due)) return due;
  const step = rule === 'postergar' ? 1 : -1;
  const seek = (direction: number): Date => {
    let date = addDays(due, direction);
    while (!isBusinessDay(date)) date = addDays(date, direction);
    return date;
  };
  const adjusted = seek(step);
  return adjusted.getMonth() === monthIndex && adjusted.getFullYear() === year ? adjusted : seek(-step);
}


/** Mesma ocorrência civil em Alertas e Próximos 7 dias; não repete mês registrado. */
export function nextPendingRecurringDueDate(today: Date, task: RecurringTask): Date | null {
  const year = today.getFullYear();
  const currentDay = new Date(year, today.getMonth(), today.getDate());
  const annual = task.frequency === 'anual';
  const monthIndex = annual ? (task.dueMonth ?? 1) - 1 : today.getMonth();
  const due = (y: number, m: number) =>
    recurringDueDate(new Date(y, m, 1), task.dueDay, task.businessDayRule);
  const candidate = due(year, monthIndex);
  const next = candidate >= currentDay ? candidate : annual ? due(year + 1, monthIndex) : due(year, monthIndex + 1);
  if (!Number.isFinite(next.getTime()) || task.lastExecutedMonth === todayLocalISO(next).slice(0, 7)) return null;
  return next;
}
