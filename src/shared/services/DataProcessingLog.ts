// ─── Types ────────────────────────────────────────────────────────────────────

export type DataProcessingEventType =
  | 'consent_granted'
  | 'export_requested'
  | 'deletion_requested'
  | 'portability';

export interface DataProcessingLogEntry {
  id: string;
  eventType: DataProcessingEventType;
  details?: string;
  createdAt: { toDate: () => Date } | null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

export {
  getDataProcessingLogSupabase as getDataProcessingLog,
  logDataProcessingEventSupabase as logDataProcessingEvent,
} from './supabase/dataPrivacySupabase';
