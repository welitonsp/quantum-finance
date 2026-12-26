import { useAuditLogsSupabase } from './supabase/useAuditLogsSupabase';

// ─── ViewModel ────────────────────────────────────────────────────────────────

export type AuditView = {
  id:        string;
  title:     string;
  subtitle:  string;
  timestamp: number;
};

export interface UseAuditLogsReturn {
  logs:          AuditView[];
  loading:       boolean;
  error:         string | null;
  hasMoreLogs:   boolean;
  isLoadingMore: boolean;
  loadMoreLogs:  () => Promise<void>;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useAuditLogs: (uid: string) => UseAuditLogsReturn =
  useAuditLogsSupabase;
