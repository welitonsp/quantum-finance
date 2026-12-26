// src/hooks/useDecisions.ts
// Leitura em tempo real do Diário de Decisões do Agente em users/{uid}/decisions.
import { useDecisionsSupabase } from './supabase/useDecisionsSupabase';

export interface AIDecision {
  id: string;
  intent: string;
  question: string;
  userDecision: 'confirmed' | 'rejected' | 'expired' | 'none';
  outcomeStatus: 'pending' | 'applied' | 'reverted' | 'n/a';
  createdAt: Date | null;
  proposedAction: { kind: string; payload: Record<string, unknown> };
  /** Registro que a ação criou ou mudou (lançamento, meta, dívida ou limite). */
  resultId?: string;
}

export interface DecisionStats {
  total: number;
  confirmed: number;
  rejected: number;
  applied: number;
  reverted: number;
}

export interface UseDecisionsReturn {
  decisions: AIDecision[];
  loading: boolean;
  stats: DecisionStats;
}

export function toStringField(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

export function toProposedAction(value: unknown): { kind: string; payload: Record<string, unknown> } {
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const payload = record['payload'];
    return {
      kind: toStringField(record['kind']),
      payload: payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : {},
    };
  }
  return { kind: '', payload: {} };
}

export function toUserDecision(value: unknown): AIDecision['userDecision'] {
  return value === 'confirmed' || value === 'rejected' || value === 'expired' || value === 'none'
    ? value
    : 'none';
}

export function toOutcomeStatus(value: unknown): AIDecision['outcomeStatus'] {
  return value === 'pending' || value === 'applied' || value === 'reverted' || value === 'n/a'
    ? value
    : 'pending';
}

/** Contagens do diário (mesma regra nas duas versões). */
export function decisionStats(decisions: AIDecision[]): DecisionStats {
  return {
    total: decisions.length,
    confirmed: decisions.filter(d => d.userDecision === 'confirmed').length,
    rejected: decisions.filter(d => d.userDecision === 'rejected').length,
    applied: decisions.filter(d => d.outcomeStatus === 'applied').length,
    reverted: decisions.filter(d => d.outcomeStatus === 'reverted').length,
  };
}

export const useDecisions: (uid: string) => UseDecisionsReturn = useDecisionsSupabase;
