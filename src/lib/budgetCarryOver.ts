// Sobra do orçamento: quanto do limite de um mês não foi gasto e pode somar ao
// limite da mesma categoria no mês seguinte. A pessoa liga por limite
// (`carryOver`); a sobra é sempre calculada na hora, nunca gravada, então um
// lançamento atrasado corrige o valor sozinho. Puro e em centavos inteiros.
import type { Transaction } from '../shared/types/transaction';
import { absCentavos, addCentavos, type Centavos } from '../shared/types/money';
import { isExpense, isInvoicePayment } from '../utils/transactionUtils';

export interface CarryOverBudget {
  category: string;
  month: string; // YYYY-MM
  targetAmountCents: Centavos;
  /** Ligado: este limite recebe a sobra do mês anterior. */
  carryOver?: boolean;
}

/** Por que não há sobra a somar; null quando há. */
export type NoCarryReason =
  | 'history-loading' // faltam lançamentos: o gasto pareceria menor que o real
  | 'no-previous'     // a categoria não tinha limite no mês anterior
  | 'month-open'      // o mês anterior ainda não terminou
  | 'no-entries'      // nenhum lançamento no mês anterior (extrato não importado)
  | 'nothing-left';   // o limite foi todo usado, ou passou

export interface CarryOver {
  /** Sobra do mês anterior, ligada ou não. */
  availableCents: Centavos;
  /** Quanto somou ao limite (zero quando desligada). */
  carriedCents: Centavos;
  /** Limite do mês com a sobra somada. */
  limitCents: Centavos;
  noCarryReason: NoCarryReason | null;
}

const ZERO = 0 as Centavos;

function keyOf(month: string, category: string | undefined): string {
  return `${month}|${(category ?? '').trim().toLowerCase()}`;
}

function previousMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 2, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/**
 * Acrescenta a sobra a cada orçamento. Regras:
 * - só soma o que sobrou; o que passou do limite não desconta do mês seguinte;
 * - só vale mês encerrado e com lançamentos;
 * - a sobra acumula: se novembro já recebeu a de outubro, a de novembro conta
 *   com ela. Basta um mês sem a opção ligada para a corrente parar.
 * O gasto é o mesmo do cartão do orçamento (saída da categoria, sem pagamento
 * de fatura), para a sobra bater com o "Restam" do mês anterior.
 */
export function withCarryOver<T extends CarryOverBudget>(
  budgets: readonly T[],
  transactions: readonly Transaction[],
  options: { currentMonth: string; historyComplete: boolean },
): Array<T & CarryOver> {
  const spent = new Map<string, Centavos>();
  const monthsWithEntries = new Set<string>();
  for (const tx of transactions) {
    if (tx.isDeleted === true || tx.deletedAt) continue;
    const month = (tx.date ?? '').slice(0, 7);
    monthsWithEntries.add(month);
    if (!isExpense(tx.type) || isInvoicePayment(tx) || tx.value_cents === undefined) continue;
    const key = keyOf(month, tx.category);
    spent.set(key, addCentavos(spent.get(key) ?? ZERO, absCentavos(tx.value_cents)));
  }

  // Do mês mais antigo para o mais novo: o limite anterior já está pronto.
  const limits = new Map<string, Centavos>();
  const results = new Map<T, CarryOver>();
  for (const budget of [...budgets].sort((a, b) => a.month.localeCompare(b.month))) {
    const prevMonth = previousMonth(budget.month);
    const prevKey = keyOf(prevMonth, budget.category);
    const prevLimit = limits.get(prevKey);
    const left = (prevLimit ?? 0) - (spent.get(prevKey) ?? 0);

    let noCarryReason: NoCarryReason | null = null;
    if (prevLimit === undefined) noCarryReason = 'no-previous';
    else if (!options.historyComplete) noCarryReason = 'history-loading';
    else if (prevMonth >= options.currentMonth) noCarryReason = 'month-open';
    else if (!monthsWithEntries.has(prevMonth)) noCarryReason = 'no-entries';
    else if (left <= 0) noCarryReason = 'nothing-left';

    const availableCents = noCarryReason === null ? left as Centavos : ZERO;
    const carriedCents = budget.carryOver === true ? availableCents : ZERO;
    const limitCents = addCentavos(budget.targetAmountCents, carriedCents);
    limits.set(keyOf(budget.month, budget.category), limitCents);
    results.set(budget, { availableCents, carriedCents, limitCents, noCarryReason });
  }

  return budgets.map(budget => ({ ...budget, ...results.get(budget)! }));
}
