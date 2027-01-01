import { useMemo } from 'react';
import type { Transaction } from '../shared/types/transaction';
import { addCentavos, fromCentavos, type Centavos } from '../shared/types/money';
import { categorySpend, budgetProjection } from '../lib/budgetProjection';
import { todayLocalISO } from '../shared/lib/txDate';
import { withCarryOver, type CarryOver } from '../lib/budgetCarryOver';
import { useBudgetStoreSupabase } from './supabase/useBudgetsSupabase';
export { BudgetUserError } from './supabase/useBudgetsSupabase';

// ─── Public Types ─────────────────────────────────────────────────────────────

export interface Budget {
  id:                string;
  category:          string;
  targetAmount:      number;
  targetAmountCents: Centavos;
  period:            'monthly';
  month:             string; // YYYY-MM
  createdAt:         number;
  /** Ligado: recebe a sobra da mesma categoria no mês anterior. */
  carryOver?:        boolean;
}

/** Orçamento com a sobra do mês anterior já calculada (`limitCents` = limite + sobra). */
export type BudgetWithCarry = Budget & CarryOver;

export interface BudgetInsight extends BudgetWithCarry {
  limitAmount:         number;
  spent:               number;
  spentCents:          Centavos;
  remaining:           number;
  remainingCents:      Centavos;
  progress:            number; // clamped [0, 1] — never NaN, never > 1
  /** Percentual gasto do limite, sem teto (136 = passou 36%). Só para exibição. */
  usedPct:             number;
  projectionWins?: number;
  projectedSpend:      number;
  projectedSpendCents: Centavos;
  status:              'success' | 'warning' | 'danger';
  /** Gasto no mês anterior para a mesma categoria (centavos inteiros). */
  prevMonthSpentCents: Centavos;
  /** Variação percentual vs mês anterior. null se não há dados anteriores. */
  vsLastMonthPct:      number | null;
}

export type BudgetWriteData = Omit<Budget, 'id' | 'createdAt' | 'targetAmountCents'>;

export interface UseBudgetsReturn {
  budgets:      BudgetWithCarry[];
  insights:     BudgetInsight[];
  loading:      boolean;
  coverage?: 'loading' | 'unavailable' | 'ready';
  addBudget:    (data: BudgetWriteData) => Promise<void>;
  removeBudget: (id: string) => Promise<void>;
  updateBudget: (id: string, data: Partial<BudgetWriteData>) => Promise<void>;
}

// ─── Module-level helpers (pure, deterministic) ───────────────────────────────

export function currentMonthStr(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

/** Returns the YYYY-MM string for the month preceding the given YYYY-MM string. */
export function prevMonthStr(month: string): string {
  const parts = month.split('-');
  const y = Number(parts[0] ?? 2000);
  const m = Number(parts[1] ?? 1);
  const d = new Date(y, m - 2, 1); // m-2: JS month is 0-based, and we want previous month
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

/** Deterministic status: danger ≥ 100%, warning ≥ 80%, success < 80%.
 *  Projected spend is also factored in so warnings appear early in the month. */
function calcStatus(progress: number, projProgress: number): BudgetInsight['status'] {
  if (progress >= 1.0 || projProgress >= 1.0) return 'danger';
  if (progress >= 0.8 || projProgress >= 0.8) return 'warning';
  return 'success';
}

const STATUS_RANK: Record<BudgetInsight['status'], number> = { danger: 0, warning: 1, success: 2 };

// ─── Hook ─────────────────────────────────────────────────────────────────────

/** Camada de armazenamento dos orçamentos. */
export interface BudgetStore {
  budgets:      Budget[];
  loading:      boolean;
  coverage?: 'loading' | 'unavailable' | 'ready';
  addBudget:    (data: BudgetWriteData) => Promise<void>;
  removeBudget: (id: string) => Promise<void>;
  updateBudget: (id: string, data: Partial<BudgetWriteData>) => Promise<void>;
}

const useBudgetStore: (uid: string) => BudgetStore =
  useBudgetStoreSupabase;

/**
 * `historyComplete`: todos os lançamentos já carregaram. Sem isso a sobra do mês
 * anterior fica fora do limite, porque o gasto pareceria menor que o real.
 */
export function useBudgets(
  uid: string,
  transactions: Transaction[],
  { historyComplete = false, includeInsights = true }: { historyComplete?: boolean; includeInsights?: boolean } = {},
): UseBudgetsReturn {
  const { budgets: stored, loading, coverage, addBudget, removeBudget, updateBudget } = useBudgetStore(uid);
  const today = todayLocalISO();
  const month = today.slice(0, 7);
  const budgets = useMemo(
    () => withCarryOver(stored, transactions, { currentMonth: month, historyComplete: historyComplete && (coverage === undefined || coverage === 'ready') }),
    [stored, transactions, historyComplete, coverage, month],
  );
  const insights = useMemo<BudgetInsight[]>(() => {
    if (!includeInsights) return [];
    return budgets
      .map(budget => {
        const spentCents = categorySpend(transactions,budget.category,budget.month);
        const spent = fromCentavos(spentCents);

        // Zero-division guard: if the limit is 0, treat as 1 for ratio calc only
        const safeTarget     = budget.limitCents > 0 ? budget.limitCents : 1;
        const progress       = Math.min(Math.max(spentCents / safeTarget, 0), 1);
        const projection = budget.month === today.slice(0,7)
          ? budgetProjection(transactions,budget.category,today,spentCents,historyComplete)
          : { cents:spentCents, wins:0 };
        const projectedCents = projection.cents;
        const projProgress   = Math.min(Math.max(projectedCents / safeTarget, 0), 1);
        const remainingCents = addCentavos(budget.limitCents, -spentCents);

        // Previous month spending for the same category (excludes invoice payments)
        const prevMonth = prevMonthStr(budget.month);
        const prevMonthSpentCents = categorySpend(transactions,budget.category,prevMonth);

        const vsLastMonthPct: number | null = prevMonthSpentCents > 0
          ? ((spentCents - prevMonthSpentCents) / prevMonthSpentCents) * 100
          : null;

        return {
          ...budget,
          limitAmount:    fromCentavos(budget.limitCents),
          spent,
          spentCents,
          remaining:      fromCentavos(remainingCents),
          remainingCents,
          progress,
          usedPct:        Math.max(spentCents / safeTarget, 0) * 100,
          projectedSpend: fromCentavos(projectedCents),
          projectionWins: projection.wins,
          projectedSpendCents: projectedCents,
          status:         calcStatus(progress, projProgress),
          prevMonthSpentCents,
          vsLastMonthPct,
        };
      })
      // Deterministic sort: severity DESC (danger first), then progress DESC within tier
      .sort((a, b) => {
        const tier = STATUS_RANK[a.status] - STATUS_RANK[b.status];
        return tier !== 0 ? tier : b.progress - a.progress;
      });
  }, [budgets, transactions, today, historyComplete, includeInsights]);

  return { budgets, insights, loading, ...(coverage ? { coverage } : {}), addBudget, removeBudget, updateBudget };
}
