import type { Transaction } from '../shared/types/transaction';
import { subtractCentavos, type Centavos } from '../shared/types/money';
import { budgetFlowDirection, getTransactionAbsCentavos } from '../utils/transactionUtils';

/**
 * Gasto acumulado dia a dia do mês escolhido, ao lado do mês anterior.
 *
 * Só soma o que já aconteceu: nada é projetado. A regra do que é gasto é a
 * mesma das Saídas do mês (sem transferência, aplicação ou pagamento de fatura
 * que já tem as compras lançadas).
 */
export interface SpendingPace {
  /** Acumulado do mês escolhido; índice 0 = dia 1. No mês corrente para em hoje. */
  current: Centavos[];
  /** Acumulado do mês anterior inteiro. */
  previous: Centavos[];
  /** Último dia somado no mês escolhido. */
  throughDay: number;
  /** false = o mês escolhido já fechou. */
  isCurrentMonth: boolean;
  totalCents: Centavos;
  /** Mês anterior até o mesmo dia; null = mês anterior sem gasto lançado. */
  previousSameDayCents: Centavos | null;
  /** Escolhido menos anterior no mesmo ponto; null = sem base. */
  differenceCents: Centavos | null;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const lengthOf = (year: number, month: number) => new Date(year, month, 0).getDate();

function cumulative(perDay: Map<string, number>, year: number, month: number, days: number): Centavos[] {
  const prefix = `${year}-${pad2(month)}-`;
  let total = 0;
  return Array.from({ length: days }, (_, i) => {
    total += perDay.get(prefix + pad2(i + 1)) ?? 0;
    return total as Centavos;
  });
}

/** null = mês futuro ou nenhum gasto nos dois meses. */
export function buildSpendingPace(
  transactions: readonly Transaction[], month: number, year: number, todayISO: string,
): SpendingPace | null {
  const viewed = `${year}-${pad2(month)}`;
  const todayMonth = todayISO.slice(0, 7);
  if (viewed > todayMonth) return null;

  const perDay = new Map<string, number>();
  for (const tx of transactions) {
    if (tx.isDeleted === true || tx.deletedAt || budgetFlowDirection(tx) !== 'expense') continue;
    const day = String(tx.date ?? tx.createdAt ?? '').slice(0, 10);
    perDay.set(day, (perDay.get(day) ?? 0) + getTransactionAbsCentavos(tx));
  }

  const isCurrentMonth = viewed === todayMonth;
  const throughDay = isCurrentMonth ? Number(todayISO.slice(8, 10)) : lengthOf(year, month);
  const previousMonth = month === 1 ? 12 : month - 1;
  const previousYear = month === 1 ? year - 1 : year;
  const current = cumulative(perDay, year, month, throughDay);
  const previous = cumulative(perDay, previousYear, previousMonth, lengthOf(previousYear, previousMonth));
  const totalCents = current[current.length - 1]!;
  const previousTotal = previous[previous.length - 1]!;
  if (totalCents === 0 && previousTotal === 0) return null;

  // Mês fechado compara com o anterior inteiro (28 dias contra 31 não é "mesmo dia").
  const previousSameDayCents = previousTotal === 0 ? null
    : isCurrentMonth ? previous[Math.min(throughDay, previous.length) - 1]! : previousTotal;
  return {
    current, previous, throughDay, isCurrentMonth, totalCents, previousSameDayCents,
    differenceCents: previousSameDayCents === null ? null : subtractCentavos(totalCents, previousSameDayCents),
  };
}
