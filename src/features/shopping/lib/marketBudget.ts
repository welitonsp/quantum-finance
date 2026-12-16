// Orçamento do mercado — motor puro, centavos inteiros.
// O teto do mês é o orçamento mensal da categoria "Alimentação" (tabela budgets,
// a mesma da tela de Orçamentos); o gasto do mês vem dos lançamentos dessa
// categoria. As listas abertas ainda não viraram lançamento, então entram como
// previsão por cima do que já foi gasto.

import { fromCentavos, toCentavos, type Centavos } from '../../../shared/types/money';
import type { ShoppingList } from '../../../shared/types/shopping';

/** Categoria cujo orçamento mensal funciona como teto do mercado. */
export const MARKET_BUDGET_CATEGORY = 'Alimentação';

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
  /** Soma das listas abertas (não concluídas). */
  openListsCents: Centavos;
  /** Teto − gasto − listas abertas. */
  afterListsCents: Centavos;
  level: MarketBudgetLevel;
}

export function summarizeMarketMonth(
  budget: MarketBudgetInput,
  lists: readonly Pick<ShoppingList, 'items' | 'status'>[],
): MarketMonthSummary {
  const target = Math.max(0, Math.trunc(budget.targetCents));
  const spent = Math.max(0, Math.trunc(budget.spentCents));
  let open = 0;
  for (const list of lists) {
    if (list.status === 'done') continue;
    open += listProjectedCents(list);
  }
  return {
    targetCents: target as Centavos,
    spentCents: spent as Centavos,
    remainingCents: (target - spent) as Centavos,
    openListsCents: open as Centavos,
    afterListsCents: (target - spent - open) as Centavos,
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
  list: Pick<ShoppingList, 'items' | 'status'>,
  budget: MarketBudgetInput,
): ListBudgetCheck | null {
  if (list.status === 'done') return null;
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

