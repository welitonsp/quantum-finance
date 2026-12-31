import type { RecurringTask, SavingsGoal, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isConsumptionExpense, isIncome } from '../../utils/transactionUtils';

const month = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7));
export function provision(goal: Pick<SavingsGoal, 'targetCents' | 'currentCents' | 'deadline'>, today: string) {
  const missing = Math.max(0, goal.targetCents - goal.currentCents);
  if (!goal.deadline || !missing) return null;
  const deposits = Math.max(1, month(goal.deadline) - month(today));
  return { deposits, amount: Math.ceil(missing / deposits), missing };
}

const key = (name: string) => name.trim().toLowerCase().replace(/\s+/g, ' ');
export function contracts(tasks: RecurringTask[], transactions: Transaction[], today: string) {
  const active = tasks.filter(t => t.active && !isIncome(t.type ?? 'saida') && t.type !== 'transferencia'
    && (!t.startDate || t.startDate <= today) && (!t.endDate || t.endDate >= today));
  const rows = new Map<string, Map<number, number[]>>();
  for (const tx of transactions) {
    if (tx.isDeleted || tx.installmentGroupId || tx.paidInvoiceMonth || !isConsumptionExpense(tx)
      || tx.date > today || month(tx.date) < month(today) - 2) continue;
    const name = key(tx.description);
    const months = rows.get(name) ?? new Map<number, number[]>();
    const m = month(tx.date);
    months.set(m, [...(months.get(m) ?? []), getTransactionAbsCentavos(tx)]);
    rows.set(name, months);
  }
  return active.map(task => {
    const name = key(task.description);
    const history = rows.get(name);
    const last = history?.has(month(today)) ? month(today) : month(today) - 1;
    const a = history?.get(last - 1);
    const b = history?.get(last);
    const before = a?.length === 1 ? a[0] : undefined;
    const now = b?.length === 1 ? b[0] : undefined;
    const rise = task.frequency !== 'anual' && before && now && now > before
      && active.filter(t => key(t.description) === name).length === 1
      ? { before, now, annual: (now - before) * 12 } : null;
    return { task, rise };
  }).filter(r => r.rise || r.task.endDate)
    .sort((a, b) => (a.task.endDate ?? '9999').localeCompare(b.task.endDate ?? '9999'));
}

export function calendarFile(label: string, day: string, stamp: Date, id: string) {
  const summary = label.replace(/[\r\n]+/g, ' ').replace(/([\\,;])/g, '\\$1');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Quantum Finance//Agenda//PT-BR',
    'BEGIN:VEVENT', 'UID:' + id + '@quantum', 'DTSTAMP:' + stamp.toISOString().replace(/[-:]/g, '').slice(0,15) + 'Z',
    'DTSTART;VALUE=DATE:' + day.replace(/-/g, ''), 'SUMMARY:' + summary,
    'BEGIN:VALARM', 'TRIGGER:-P7D', 'ACTION:DISPLAY', 'DESCRIPTION:Revisar prazo',
    'END:VALARM', 'END:VEVENT', 'END:VCALENDAR', ''];
  return lines.map(line => line.replace(/(.{18})(?=.)/gu, '$1\r\n ')).join('\r\n');
}
