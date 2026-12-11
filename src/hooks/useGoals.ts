// src/hooks/useGoals.ts
// CRUD de metas de poupança em users/{uid}/goals
import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  collection, query, orderBy, onSnapshot,
  addDoc, updateDoc, deleteDoc, doc, serverTimestamp,
} from 'firebase/firestore';
import Decimal from 'decimal.js';
import { db } from '../shared/api/firebase/index';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import type { SavingsGoal } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { todayLocalISO } from '../shared/lib/txDate';
import { DATA_BACKEND } from '../shared/config/backend';
import { useGoalStoreSupabase } from './supabase/useGoalsSupabase';
import { inflateCents } from '../lib/inflation';

export type GoalCreateInput = Omit<SavingsGoal, 'id' | 'createdAt' | 'updatedAt'>;
export type GoalUpdateInput = Partial<GoalCreateInput>;

/** SavingsGoal enriquecida com campos computados derivados. */
export interface EnrichedGoal extends SavingsGoal {
  /** Contribuição mensal necessária para atingir a meta até targetDate (centavos inteiros). 0 se sem prazo ou prazo expirado. */
  monthlyContributionNeeded: Centavos;
  /** Dias restantes até o prazo. null se sem prazo. Negativo se expirado. */
  daysRemaining: number | null;
  /**
   * Alvo corrigido pelo IPCA de referência até o prazo (centavos): o valor digitado
   * é lido em reais de hoje. Igual a targetCents sem prazo ou com prazo vencido.
   */
  inflatedTargetCents: Centavos;
  /** Contribuição mensal para chegar ao alvo corrigido no prazo. 0 se sem prazo/expirado/atingida. */
  monthlyContributionNeededReal: Centavos;
}

interface UseGoalsReturn {
  goals:      EnrichedGoal[];
  loading:    boolean;
  addGoal:    (data: GoalCreateInput) => Promise<string>;
  updateGoal: (id: string, data: GoalUpdateInput) => Promise<void>;
  removeGoal: (id: string) => Promise<void>;
  /** Atualiza currentCents de uma meta (ex: após cálculo de saldo). */
  setProgress:(id: string, currentCents: Centavos) => Promise<void>;
}

/** Pure function: compute derived fields for a single goal. Exported for testing. */
export function enrichGoal(goal: SavingsGoal, todayMs: number = Date.now()): EnrichedGoal {
  return enrichGoalForDay(goal, todayMs, todayLocalISO(new Date(todayMs)));
}

function enrichGoalForDay(goal: SavingsGoal, todayMs: number, civilToday: string): EnrichedGoal {
  let daysRemaining: number | null = null;
  let monthlyContributionNeeded: Centavos = 0 as Centavos;
  let inflatedTargetCents: Centavos = goal.targetCents;
  let monthlyContributionNeededReal: Centavos = 0 as Centavos;

  if (goal.deadline) {
    // Both calendar dates use UTC midnight for subtraction, not elapsed wall-clock time.
    const deadlineMs = Date.parse(goal.deadline);
    const referenceMs = /^\d{4}-\d{2}-\d{2}$/.test(goal.deadline) ? Date.parse(civilToday) : todayMs;
    daysRemaining = Math.ceil((deadlineMs - referenceMs) / 86_400_000);

    const shortfallCents = new Decimal(goal.targetCents).minus(goal.currentCents);
    if (shortfallCents.greaterThan(0) && daysRemaining > 0) {
      // months remaining = days / 30.4375 (average Gregorian month)
      const monthsLeft = new Decimal(daysRemaining).div('30.4375');
      if (monthsLeft.greaterThan(0)) {
        const perMonth = shortfallCents.div(monthsLeft).toDecimalPlaces(0, Decimal.ROUND_CEIL);
        monthlyContributionNeeded = perMonth.toNumber() as Centavos;
      }
    }
    if (daysRemaining > 0) {
      const monthsLeft = new Decimal(daysRemaining).div('30.4375');
      inflatedTargetCents = inflateCents(goal.targetCents, monthsLeft);
      const realShortfall = new Decimal(inflatedTargetCents).minus(goal.currentCents);
      if (realShortfall.greaterThan(0)) {
        monthlyContributionNeededReal = realShortfall
          .div(monthsLeft).toDecimalPlaces(0, Decimal.ROUND_CEIL).toNumber() as Centavos;
      }
    }
  }

  return { ...goal, daysRemaining, monthlyContributionNeeded, inflatedTargetCents, monthlyContributionNeededReal };
}

/** Camada de armazenamento das metas (Firebase ou Supabase, escolhida no build). */
export interface GoalStore {
  rawGoals:    SavingsGoal[];
  loading:     boolean;
  addGoal:     (data: GoalCreateInput) => Promise<string>;
  updateGoal:  (id: string, data: GoalUpdateInput) => Promise<void>;
  removeGoal:  (id: string) => Promise<void>;
  setProgress: (id: string, currentCents: Centavos) => Promise<void>;
}

function useGoalStoreFirebase(uid: string): GoalStore {
  const [rawGoals, setRawGoals] = useState<SavingsGoal[]>([]);
  const [loading,  setLoading]  = useState(true);

  useEffect(() => {
    if (!uid) { setRawGoals([]); setLoading(false); return; }
    setLoading(true);

    const ref = collection(db, 'users', uid, 'goals');
    const q   = query(ref, orderBy('createdAt', 'asc'));

    const unsub = onSnapshot(
      q,
      snap => {
        setRawGoals(snap.docs.map(d => ({
          ...(d.data() as Omit<SavingsGoal, 'id'>),
          id: d.id,
        })));
        setLoading(false);
      },
      err => { logSanitizedFirebaseError('goals_load', err); setLoading(false); },
    );
    return () => unsub();
  }, [uid]);

  const addGoal = useCallback(async (data: GoalCreateInput): Promise<string> => {
    if (!uid) throw new Error('Utilizador não autenticado.');
    const ref = collection(db, 'users', uid, 'goals');
    const docRef = await addDoc(ref, {
      ...data,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return docRef.id;
  }, [uid]);

  const updateGoal = useCallback(async (id: string, data: GoalUpdateInput): Promise<void> => {
    if (!uid || !id) return;
    await updateDoc(doc(db, 'users', uid, 'goals', id), {
      ...data,
      updatedAt: serverTimestamp(),
    });
  }, [uid]);

  const removeGoal = useCallback(async (id: string): Promise<void> => {
    if (!uid || !id) return;
    await deleteDoc(doc(db, 'users', uid, 'goals', id));
  }, [uid]);

  const setProgress = useCallback(async (id: string, currentCents: Centavos): Promise<void> => {
    if (!uid || !id) return;
    await updateDoc(doc(db, 'users', uid, 'goals', id), {
      currentCents,
      updatedAt: serverTimestamp(),
    });
  }, [uid]);

  return { rawGoals, loading, addGoal, updateGoal, removeGoal, setProgress };
}

const useGoalStore: (uid: string) => GoalStore =
  DATA_BACKEND === 'supabase' ? useGoalStoreSupabase : useGoalStoreFirebase;

export function useGoals(uid: string): UseGoalsReturn {
  const { rawGoals, ...actions } = useGoalStore(uid);
  const civilToday = todayLocalISO();
  const goals = useMemo<EnrichedGoal[]>(() => {
    const todayMs = Date.now();
    return rawGoals.map(g => enrichGoalForDay(g, todayMs, civilToday));
  }, [rawGoals, civilToday]);
  return { goals, ...actions };
}

