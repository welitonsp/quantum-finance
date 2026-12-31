import { scheduledDueDate } from '../features/simulation/recurringDueDate';
import { todayLocalISO } from '../shared/lib/txDate';
import type { Centavos } from '../shared/types/money';
import { toCentavos } from '../shared/types/money';
import type { RecurringTask } from '../shared/types/transaction';

/**
 * Resumo das recorrentes ativas, em centavos inteiros.
 *
 * Receitas fixas (salário, aluguel recebido) ficam fora do impacto das
 * despesas: antes o salário entrava no "Impacto mensal" da tela Despesas Fixas
 * e aparecia como "Despesa fixa" nos alertas do painel.
 *
 * Anual entra no mensal como 1/12 (resto da divisão vai para o anual, que é
 * exato). Sem float: usa `value_cents` e, só na falta dele, converte `value`.
 */
export interface RecurringSummary {
  /** Despesas fixas por mês (mensais + anuais/12, arredondado para baixo). */
  despesaMensalCents: Centavos;
  /** Despesas fixas por ano (mensais×12 + anuais), exato. */
  despesaAnualCents: Centavos;
  /** Receitas fixas por mês (mensais + anuais/12). */
  receitaMensalCents: Centavos;
  despesasAtivas: number;
  receitasAtivas: number;
}

export function recurringCents(task: Pick<RecurringTask, 'value_cents' | 'value'>): Centavos {
  if (typeof task.value_cents === 'number') return task.value_cents;
  return toCentavos(task.value ?? 0);
}

export function isRecurringIncome(task: Pick<RecurringTask, 'type'>): boolean {
  return task.type === 'entrada';
}

/** Conta de uma vez só: começa e termina no próprio vencimento. */
export function isOneOff(task: Pick<RecurringTask, 'startDate' | 'endDate'>): boolean {
  return !!task.endDate && task.startDate === task.endDate;
}

/**
 * As que se repetem, com as que ainda vão começar e sem as encerradas ou de uma vez só.
 * Sai a vigência para o custo por mês não ser zero enquanto a primeira não chega.
 */
export function repeatingTasks(tasks: readonly RecurringTask[], today: string): RecurringTask[] {
  return tasks.filter(t => !isOneOff(t) && !(t.endDate && t.endDate < today))
    .map(({ startDate: _start, endDate: _end, ...t }) => t);
}

export function summarizeRecurring(tasks: readonly RecurringTask[] | null | undefined, today = new Date()): RecurringSummary {
  let despesaMensal = 0;
  let despesaAnual = 0;
  let receitaMensal = 0;
  let despesasAtivas = 0;
  let receitasAtivas = 0;

  for (const task of tasks ?? []) {
    if (task.active === false) continue;
    const cents = recurringCents(task);
    const anual = task.frequency === 'anual';
    let count = anual ? 1 : 12;
    if (task.startDate || task.endDate) {
      count = 0;
      for (let i = 0; i < 12; i++) {
        const month = new Date(today.getFullYear(), today.getMonth() + i, 1);
        if (anual && month.getMonth() + 1 !== task.dueMonth) continue;
        if (scheduledDueDate(month, task)) count++;
      }
      if (!isRecurringIncome(task)) despesaAnual += cents * count;
      const now = todayLocalISO(today);
      if ((task.startDate && task.startDate > now) || (task.endDate && task.endDate < now)) continue;
    } else if (!isRecurringIncome(task)) {
      despesaAnual += cents * count;
    }
    const mensalCents = anual ? (cents - (cents % 12)) / 12 : cents;
    if (isRecurringIncome(task)) {
      receitasAtivas++;
      receitaMensal += mensalCents;
    } else {
      despesasAtivas++;
      despesaMensal += mensalCents;
    }
  }

  return {
    despesaMensalCents: despesaMensal as Centavos,
    despesaAnualCents: despesaAnual as Centavos,
    receitaMensalCents: receitaMensal as Centavos,
    despesasAtivas,
    receitasAtivas,
  };
}
