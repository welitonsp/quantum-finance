import type { FinancialMetrics } from './useFinancialMetrics';
import { useScoreHistorySupabase } from './supabase/useScoreHistorySupabase';

export interface ScoreHistoryEntry {
  month:       string; // YYYY-MM
  score:       number; // 0-100
  taxaPoupanca:    number;
  endividamento:   number;
  reservaMeses:    number;
  comprometimento: number;
}

export interface ScoreHistoryState {
  history: ScoreHistoryEntry[];
  loading: boolean;
}

export function currentMonthKey(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export const useScoreHistory: (uid: string, metrics: FinancialMetrics | null) => ScoreHistoryState =
  useScoreHistorySupabase;
