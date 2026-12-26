import { todayLocalISO } from '../shared/lib/txDate';
import { useChallengeStoreSupabase } from './supabase/useChallengesSupabase';

export interface Challenge {
  id:           string;
  category:     string;
  targetPct:    number;  // reduction % target, e.g. 20 = reduce by 20%
  baselineCents: number; // avg monthly spend in that category (baseline)
  deadlineDays: number;  // challenge duration in days from creation
  startDate:    string;  // YYYY-MM-DD
  endDate:      string;  // YYYY-MM-DD
  xp:           number;  // accumulated XP
  status:       'active' | 'won' | 'lost';
  schemaVersion: 1;
  createdAt?:   unknown;
}

export interface CreateChallengeInput {
  category:      string;
  targetPct:     number;
  baselineCents: number;
  deadlineDays:  number;
}

function addDaysToISO(iso: string, days: number): string {
  const d = new Date(iso);
  // A data civil não deve perder ou ganhar um dia na mudança de fuso/DST.
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Janela do desafio: começa hoje e termina após `deadlineDays` dias. */
export function challengeDates(deadlineDays: number): { startDate: string; endDate: string } {
  const startDate = todayLocalISO();
  return { startDate, endDate: addDaysToISO(startDate, deadlineDays) };
}

export interface ChallengeStore {
  challenges: Challenge[];
  loading: boolean;
  createChallenge: (input: CreateChallengeInput) => Promise<void>;
  updateXP: (challengeId: string, newXP: number, status: Challenge['status']) => Promise<void>;
  deleteChallenge: (challengeId: string) => Promise<void>;
}

export const useChallenges: (uid: string) => ChallengeStore =
  useChallengeStoreSupabase;

// ─── XP milestone computation ────────────────────────────────────────────────

export const XP_MILESTONES = [
  { pct: 25, xp: 50,  badge: '🥉', label: '25% concluído' },
  { pct: 50, xp: 100, badge: '🥈', label: 'Metade do caminho' },
  { pct: 75, xp: 200, badge: '🥇', label: '75% concluído' },
  { pct: 100, xp: 500, badge: '🏆', label: 'Desafio conquistado!' },
] as const;

export function computeChallengeProgress(
  challenge: Challenge,
  spentCents: number, // actual spending so far in challenge window
): {
  progressPct: number;   // how close to goal reduction (0–100)
  currentReductionPct: number; // actual reduction vs baseline (can be negative)
  xpEarned: number;
  nextMilestone: typeof XP_MILESTONES[number] | null;
  isExpired: boolean;
} {
  const today = todayLocalISO();
  const isExpired = today > challenge.endDate;

  // Days elapsed / total days ratio
  const totalMs   = new Date(challenge.endDate).getTime() - new Date(challenge.startDate).getTime();
  const elapsedMs = Math.max(0, new Date(today).getTime() - new Date(challenge.startDate).getTime());
  const elapsedRatio = Math.min(1, totalMs > 0 ? elapsedMs / totalMs : 0);

  // Pro-rate baseline to elapsed period
  const proratedBaseline = challenge.baselineCents * elapsedRatio;
  const actualReductionPct = proratedBaseline > 0
    ? Math.round(((proratedBaseline - spentCents) / proratedBaseline) * 100)
    : 0;

  // Progress toward the target reduction %
  const progressPct = challenge.targetPct > 0
    ? Math.min(100, Math.max(0, Math.round((actualReductionPct / challenge.targetPct) * 100)))
    : 0;

  // XP earned based on milestones
  let xpEarned = 0;
  for (const m of XP_MILESTONES) {
    if (progressPct >= m.pct) xpEarned = m.xp;
  }

  const nextMilestone = XP_MILESTONES.find(m => progressPct < m.pct) ?? null;

  return { progressPct, currentReductionPct: actualReductionPct, xpEarned, nextMilestone, isExpired };
}
