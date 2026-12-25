// src/hooks/useAiConsent.ts
// Espelho realtime do consentimento de IA em users/{uid}/consents/current.
// O gate real é server-trusted (assertAiConsent, fail-closed); este hook só
// permite refletir o estado na UI sem esperar o erro do servidor.
import { useAiConsentSupabase } from './supabase/useAiConsentSupabase';

export interface UseAiConsentReturn {
  /** true somente quando o documento existe e `ai === true`. Fail-closed em qualquer outro caso. */
  aiGranted: boolean;
  loading:   boolean;
}

export const useAiConsent: (uid: string) => UseAiConsentReturn =
  useAiConsentSupabase;
