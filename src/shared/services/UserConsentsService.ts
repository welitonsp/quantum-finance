// ─── Types ────────────────────────────────────────────────────────────────────

export interface UserConsents {
  analytics: boolean; // Consentimento para uso em melhorias do produto
  ai:        boolean; // Consentimento para processamento por IA
  updatedAt: { toDate: () => Date } | null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export {
  getUserConsentsSupabase as getUserConsents,
  saveUserConsentsSupabase as saveUserConsents,
} from './supabase/userConsentsSupabase';
