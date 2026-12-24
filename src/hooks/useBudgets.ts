import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection, query, orderBy, onSnapshot,
  addDoc, deleteDoc, updateDoc, doc,
  serverTimestamp,
  type Timestamp,
} from 'firebase/firestore';
import { db } from '../shared/api/firebase/index';
import type { Transaction } from '../shared/types/transaction';
import { absCentavos, addCentavos, fromCentavos, toCentavos, type Centavos } from '../shared/types/money';
import { isExpense as checkExpense, isInvoicePayment } from '../utils/transactionUtils';
import { DATA_BACKEND } from '../shared/config/backend';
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

function normCat(cat: string | undefined): string {
  return (cat ?? '').trim().toLowerCase();
}

/** Project current-month spend to end-of-month. Returns spent as-is for past months. */
function calcProjected(spent: number, month: string): number {
  if (month !== currentMonthStr()) return spent;
  const now         = new Date();
  const dayOfMonth  = now.getDate();
  if (dayOfMonth <= 0) return spent; // defensive: should never happen
  const daysInMonth = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  return (spent / dayOfMonth) * daysInMonth;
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

/** Camada de armazenamento dos orçamentos (Firebase ou Supabase, escolhida no build). */
export interface BudgetStore {
  budgets:      Budget[];
  loading:      boolean;
  addBudget:    (data: BudgetWriteData) => Promise<void>;
  removeBudget: (id: string) => Promise<void>;
  updateBudget: (id: string, data: Partial<BudgetWriteData>) => Promise<void>;
}

function useBudgetStoreFirebase(uid: string): BudgetStore {
  const [budgets, setBudgets] = useState<Budget[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!uid) { setLoading(false); return; }

    const col   = collection(db, 'users', uid, 'budgets');
    const q     = query(col, orderBy('createdAt', 'desc'));

    const unsub = onSnapshot(
      q,
      snap => {
        setBudgets(snap.docs.map(d => {
          const r  = d.data();
          const ts = r['createdAt'] as number | Timestamp | undefined;
          return {
            id:           d.id,
            category:     String(r['category'] ?? ''),
            targetAmountCents: typeof r['targetAmount'] === 'number' && Number.isSafeInteger(r['targetAmount'])
              ? r['targetAmount'] as Centavos
              : 0 as Centavos,
            targetAmount: typeof r['targetAmount'] === 'number' && Number.isSafeInteger(r['targetAmount'])
              ? fromCentavos(r['targetAmount'])
              : 0,
            period:       'monthly' as const,
            month:        String(r['month'] ?? currentMonthStr()),
            createdAt:    typeof ts === 'number'
              ? ts
              : (ts as Timestamp | undefined)?.toMillis?.() ?? Date.now(),
          };
        }));
        setLoading(false);
      },
      () => setLoading(false), // silent error — keep previous state
    );

    return unsub;
  }, [uid]);

  // ── Compute insights (pure derivation — no extra Firestore calls) ─────────
  // ── CRUD ──────────────────────────────────────────────────────────────────
  const addBudget = useCallback(async (data: BudgetWriteData) => {
    if (!uid) return;
    // Levar a sobra só existe no Supabase; as Rules do legado recusam o campo.
    const { carryOver: _carryOver, ...fields } = data;
    await addDoc(collection(db, 'users', uid, 'budgets'), {
      ...fields,
      targetAmount: toCentavos(data.targetAmount),
      schemaVersion: 2,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }, [uid]);

  const removeBudget = useCallback(async (id: string) => {
    if (!uid) return;
    await deleteDoc(doc(db, 'users', uid, 'budgets', id));
  }, [uid]);

  const updateBudget = useCallback(async (id: string, data: Partial<BudgetWriteData>) => {
    if (!uid) return;
    const { carryOver: _carryOver, ...fields } = data;
    const payload: Record<string, unknown> = { ...fields, updatedAt: serverTimestamp() };
    if (data.targetAmount !== undefined) payload['targetAmount'] = toCentavos(data.targetAmount);
    await updateDoc(doc(db, 'users', uid, 'budgets', id), payload);
  }, [uid]);

  return { budgets, loading, addBudget, removeBudget, updateBudget };
}

const useBudgetStore: (uid: string) => BudgetStore =
  DATA_BACKEND === 'supabase' ? useBudgetStoreSupabase : useBudgetStoreFirebase;

/**
 * `historyComplete`: todos os lançamentos já carregaram. Sem isso a sobra do mês
 * anterior fica fora do limite, porque o gasto pareceria menor que o real.
 */
export function useBudgets(
  uid: string,
  transactions: Transaction[],
  { historyComplete = false }: { historyComplete?: boolean } = {},
): UseBudgetsReturn {
  const { budgets: stored, loading, addBudget, removeBudget, updateBudget } = useBudgetStore(uid);
  const budgets = useMemo(
    () => withCarryOver(stored, transactions, { currentMonth: currentMonthStr(), historyComplete }),
    [stored, transactions, historyComplete],
  );

  const insights = useMemo<BudgetInsight[]>(() => {
    return budgets
      .map(budget => {
        const normKey = normCat(budget.category);

        // Sum expenses matching category + month (excludes invoice payments)
        const spentCents = transactions.reduce((sum, tx) => {
          const isExpense = checkExpense(tx.type) && !isInvoicePayment(tx);
          const txMonth   = (tx.date ?? '').slice(0, 7);
          if (!isExpense || txMonth !== budget.month || normCat(tx.category) !== normKey) return sum;
          if (tx.value_cents === undefined) return sum;
          return addCentavos(sum, absCentavos(tx.value_cents));
        }, 0 as Centavos);
        const spent = fromCentavos(spentCents);

        // Zero-division guard: if the limit is 0, treat as 1 for ratio calc only
        const safeTarget     = budget.limitCents > 0 ? budget.limitCents : 1;
        const progress       = Math.min(Math.max(spentCents / safeTarget, 0), 1);
        const projected      = calcProjected(spent, budget.month);
        const projectedCents = toCentavos(projected);
        const projProgress   = Math.min(Math.max(projectedCents / safeTarget, 0), 1);
        const remainingCents = addCentavos(budget.limitCents, -spentCents);

        // Previous month spending for the same category (excludes invoice payments)
        const prevMonth = prevMonthStr(budget.month);
        const prevMonthSpentCents = transactions.reduce((sum, tx) => {
          const isExpense = checkExpense(tx.type) && !isInvoicePayment(tx);
          const txMonth   = (tx.date ?? '').slice(0, 7);
          if (!isExpense || txMonth !== prevMonth || normCat(tx.category) !== normKey) return sum;
          if (tx.value_cents === undefined) return sum;
          return addCentavos(sum, absCentavos(tx.value_cents));
        }, 0 as Centavos);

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
          projectedSpend: projected,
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
  }, [budgets, transactions]);

  return { budgets, insights, loading, addBudget, removeBudget, updateBudget };
}
