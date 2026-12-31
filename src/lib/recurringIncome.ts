import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { parseTxDate } from '../shared/lib/txDate';
import { toCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';
import type { RecurringTask } from '../shared/types/transaction';
import { isIncome } from '../utils/transactionUtils';

/**
 * Receitas recorrentes (salário, aluguel recebido…) que ainda vão cair no mês
 * `yyyymm` e por isso não estão nos lançamentos: ativas, de entrada, que vencem
 * nesse mês (mensais sempre; anuais só no `dueMonth`) e ainda não materializadas
 * (`lastExecutedMonth` anterior ao mês). Quando o servidor gera o lançamento,
 * `lastExecutedMonth` vira o mês e a receita passa a contar só pela transação,
 * sem contar duas vezes.
 */
export function pendingRecurringIncomeCents(
  recurringTasks: readonly RecurringTask[],
  yyyymm: string,
): Centavos {
  const month = Number(yyyymm.slice(5, 7));
  let total = 0;
  for (const t of recurringTasks) {
    if (!t.active || !isIncome(t.type ?? '')) continue;
    if (!scheduledDueDate(parseTxDate(yyyymm + '-01'), t)) continue;
    if (occurrenceRegistered(t, yyyymm)) continue;
    if (t.frequency === 'anual' && t.dueMonth !== month) continue;
    const cents = t.value_cents ?? toCentavos(t.value);
    if (Number.isSafeInteger(cents) && cents > 0) total += cents;
  }
  return total as Centavos;
}
