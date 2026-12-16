import { formatBRL, toCentavos } from '../../shared/types/money';
import type { RecurringTask } from '../../shared/types/transaction';
import { todayLocalISO } from '../../shared/lib/txDate';
import { isExpense, isIncome } from '../../utils/transactionUtils';
import { recurringDueDate } from './recurringDueDate';

type AnnualExpense = { id: string; description: string; date: string; cents: number };

function nextAnnualExpense(task: RecurringTask, today: Date, todayKey: string): AnnualExpense | null {
  const { dueMonth, dueDay } = task;
  if (dueMonth === undefined || !Number.isInteger(dueMonth) || dueMonth < 1 || dueMonth > 12
    || !Number.isInteger(dueDay) || dueDay < 1 || dueDay > 31) return null;

  let cents: number;
  try {
    cents = task.value_cents ?? toCentavos(task.value);
  } catch {
    return null;
  }
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;

  const year = today.getFullYear();
  const inYear = (y: number) => todayLocalISO(recurringDueDate(new Date(y, dueMonth - 1, 1), dueDay, task.businessDayRule));
  const thisYear = inYear(year);
  return {
    id: task.id,
    description: task.description.trim() || 'Despesa anual',
    date: thisYear < todayKey ? inYear(year + 1) : thisYear,
    cents,
  };
}

function ExpenseRows({ rows }: { rows: AnnualExpense[] }) {
  return (
    <ul className="divide-y divide-quantum-border">
      {rows.map(({ id, description, date, cents }) => (
        <li key={id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
          <div className="min-w-0 break-words">
            <p className="text-sm text-quantum-fg">{description}</p>
            <time dateTime={date} className="text-xs text-quantum-fgMuted">{date.split('-').reverse().join('/')}</time>
          </div>
          <span className="text-sm font-medium tabular-nums text-quantum-fg">{formatBRL(cents)}</span>
        </li>
      ))}
    </ul>
  );
}

export default function AnnualExpenseCalendar({ tasks }: { tasks: RecurringTask[] }) {
  const active = tasks.filter(task => task.active && task.frequency === 'anual' && isExpense(task.type ?? ''));
  // Receitas anuais (ex.: 13º) também ficam fora da projeção; avisar em vez de omitir calado.
  const annualIncomes = tasks.filter(task => task.active && task.frequency === 'anual' && isIncome(task.type ?? ''));
  const incomeNotice = annualIncomes.length > 0 && (
    <p className="text-xs text-quantum-fgMuted">
      {annualIncomes.length === 1 ? 'Há 1 receita anual cadastrada' : `Há ${annualIncomes.length} receitas anuais cadastradas`} (por exemplo, 13º).
      A projeção também não agenda receitas anuais; por isso ela pode ficar mais pessimista que o real.
    </p>
  );
  if (active.length === 0) {
    if (!incomeNotice) return null;
    return (
      <section aria-label="Receitas anuais" className="rounded-2xl border border-quantum-border bg-quantum-card p-4 space-y-2">
        <h2 className="text-sm font-semibold text-quantum-fg">Receitas anuais</h2>
        {incomeNotice}
      </section>
    );
  }

  const today = new Date();
  const todayKey = todayLocalISO(today);
  const rows = active.map(task => nextAnnualExpense(task, today, todayKey))
    .filter(row => row !== null)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));

  return (
    <section aria-label="Próximas despesas anuais" className="rounded-2xl border border-quantum-border bg-quantum-card p-4 space-y-2">
      <h2 className="text-sm font-semibold text-quantum-fg">Próximas despesas anuais</h2>
      <p className="text-xs text-quantum-fgMuted">
        Datas e valores do cadastro, sem confirmação de pagamento. A projeção não agenda essas despesas nos vencimentos.
        Se já foram registradas, elas podem fazer parte da média histórica.
      </p>
      {rows.length > 0 && <ExpenseRows rows={rows.slice(0, 3)} />}
      {rows.length > 3 && (
        <details className="text-sm text-quantum-fg">
          <summary className="cursor-pointer py-1">Ver as demais despesas anuais</summary>
          <ExpenseRows rows={rows.slice(3)} />
        </details>
      )}
      {rows.length < active.length && (
        <p className="text-xs text-quantum-fgMuted">Há cadastro anual sem data ou valor válido. Revise em Recorrências.</p>
      )}
      {incomeNotice}
    </section>
  );
}
