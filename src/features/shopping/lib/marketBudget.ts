// Orçamento do mercado — motor puro, centavos inteiros.
// O teto do mês é o orçamento mensal da categoria "Alimentação" (tabela budgets,
// a mesma da tela de Orçamentos); o gasto do mês vem dos lançamentos dessa
// categoria. As listas abertas ainda não viraram lançamento, então entram como
// previsão por cima do que já foi gasto, cada uma só no mês em que está marcada.

import { formatBRL, fromCentavos, toCentavos, type Centavos } from '../../../shared/types/money';
import type { ShoppingList } from '../../../shared/types/shopping';

/** Categoria cujo orçamento mensal funciona como teto do mercado. */
export const MARKET_BUDGET_CATEGORY = 'Alimentação';

/** Simulação local de uma saída adicional. Nunca altera o orçamento nem o caixa. */
export function marketCashImpact(available: number | null, remaining: number, amount: number): string | undefined {
  if (available === null || amount <= 0 || ![available, remaining, amount].every(Number.isSafeInteger)) return undefined;
  const cash = available - amount;
  const budget = remaining - amount;
  if (!Number.isSafeInteger(cash) || !Number.isSafeInteger(budget)) return undefined;
  const margin = cash < 0 ? 'faltariam ' + formatBRL(-cash) : 'restariam ' + formatBRL(cash);
  const limit = budget < 0 ? 'o excesso seria de ' + formatBRL(-budget) : 'restariam ' + formatBRL(budget);
  const cap = Math.min(available, remaining);
  const tip = cap > 0 && cap < amount ? ' Para respeitar os dois limites, reduza para ' + formatBRL(cap) + '.' : '';
  return 'Se ' + formatBRL(amount) + ' saíssem hoje à vista, além dos gastos já registrados, ' + margin +
    ' na margem de Hoje. Em Alimentação, ' + limit + '.' + tip;
}

export type MarketBudgetLevel = 'ok' | 'perto' | 'estourado';

export interface MarketBudgetInput {
  targetCents: number;
  spentCents: number;
}

/** Quanto a lista ainda deve custar: o preço real dos itens já pegos e o estimado do resto. */
export function listProjectedCents(list: Pick<ShoppingList, 'items'>): Centavos {
  let total = 0;
  for (const item of list.items) {
    const real = item.checked && item.actualTotalCents !== undefined && Number.isSafeInteger(item.actualTotalCents)
      ? item.actualTotalCents
      : undefined;
    const value = real ?? (Number.isSafeInteger(item.estimatedTotalCents) ? item.estimatedTotalCents : 0);
    if (value > 0) total += value;
  }
  return total as Centavos;
}

/** Nível do mês: até 80% do teto está tranquilo, até 100% está perto, acima estourou. */
export function budgetLevel(usedCents: number, targetCents: number): MarketBudgetLevel {
  if (targetCents <= 0) return usedCents > 0 ? 'estourado' : 'ok';
  if (usedCents > targetCents) return 'estourado';
  // 80% em aritmética inteira: used * 5 >= target * 4
  if (usedCents * 5 >= targetCents * 4) return 'perto';
  return 'ok';
}

export interface MarketMonthSummary {
  targetCents: Centavos;
  spentCents: Centavos;
  /** Teto − gasto (negativo quando já passou). */
  remainingCents: Centavos;
  /** Soma das listas não concluídas deste mês; lista sem data conta no mês atual. */
  openListsCents: Centavos;
  /** Teto − gasto − listas abertas. */
  afterListsCents: Centavos;
  /** Listas não concluídas de meses anteriores: mostradas à parte, fora da conta. */
  overdueListsCents: Centavos;
  /** Listas marcadas para os próximos meses: fora da conta deste mês. */
  laterListsCents: Centavos;
  level: MarketBudgetLevel;
}

type DatedList = Pick<ShoppingList, 'items' | 'status' | 'scheduledDate'>;

/** `month` em aaaa-mm. */
export function summarizeMarketMonth(
  budget: MarketBudgetInput,
  lists: readonly DatedList[],
  month: string,
): MarketMonthSummary {
  const target = Math.max(0, Math.trunc(budget.targetCents));
  const spent = Math.max(0, Math.trunc(budget.spentCents));
  let open = 0;
  let overdue = 0;
  let later = 0;
  for (const list of lists) {
    if (list.status === 'done') continue;
    const cents = listProjectedCents(list);
    const listMonth = list.scheduledDate?.slice(0, 7) ?? month;
    if (listMonth < month) overdue += cents;
    else if (listMonth > month) later += cents;
    else open += cents;
  }
  return {
    targetCents: target as Centavos,
    spentCents: spent as Centavos,
    remainingCents: (target - spent) as Centavos,
    openListsCents: open as Centavos,
    afterListsCents: (target - spent - open) as Centavos,
    overdueListsCents: overdue as Centavos,
    laterListsCents: later as Centavos,
    level: budgetLevel(spent + open, target),
  };
}

export interface ListBudgetCheck {
  /** Quanto esta lista deve custar ao final. */
  projectedCents: Centavos;
  /** Quanto sobra do teto do mês depois desta lista (negativo = passa). */
  leftAfterCents: Centavos;
  level: MarketBudgetLevel;
}

/** Aviso durante a compra: o gasto do mês mais esta lista cabe no teto? */
export function checkListAgainstBudget(
  list: DatedList,
  budget: MarketBudgetInput,
  month: string,
): ListBudgetCheck | null {
  if (list.status === 'done') return null;
  // O teto e o gasto são deste mês: não dizem nada sobre uma lista dos próximos.
  if (list.scheduledDate && list.scheduledDate.slice(0, 7) > month) return null;
  const target = Math.max(0, Math.trunc(budget.targetCents));
  if (target <= 0) return null;
  const spent = Math.max(0, Math.trunc(budget.spentCents));
  const projected = listProjectedCents(list);
  return {
    projectedCents: projected,
    leftAfterCents: (target - spent - projected) as Centavos,
    level: budgetLevel(spent + projected, target),
  };
}

/** Texto digitado → reais (duas casas), ou null quando não é um valor positivo. */
export function parseBudgetInput(raw: string): number | null {
  const text = raw.trim();
  if (text === '') return null;
  try {
    const cents = toCentavos(text);
    return cents > 0 ? fromCentavos(cents) : null;
  } catch {
    return null;
  }
}

