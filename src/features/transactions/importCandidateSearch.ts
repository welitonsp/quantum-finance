import type { Transaction } from '../../shared/types/transaction';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { getSupabase } from '../../shared/api/supabase/client';
import {
  mapTransactionRow,
  TRANSACTION_COLUMNS,
  type TransactionRow,
} from '../../shared/services/supabase/transactionRepoSupabase';

const DEFAULT_MAX_CANDIDATES = 300;
const MAX_CANDIDATES_CEILING = 500;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type FindImportCandidateTransactionsParams = {
  uid: string;
  periodStart: string;
  periodEnd: string;
  maxCandidates?: number;
};

function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function resolveMaxCandidates(maxCandidates: number | undefined): number {
  if (maxCandidates === undefined || !Number.isFinite(maxCandidates)) return DEFAULT_MAX_CANDIDATES;
  const requested = Math.floor(maxCandidates);
  if (requested <= 0) return DEFAULT_MAX_CANDIDATES;
  return Math.min(requested, MAX_CANDIDATES_CEILING);
}

const queryCandidates = async (periodStart: string, periodEnd: string, max: number): Promise<Transaction[]> => {
  const { data, error } = await getSupabase()
    .from('transactions')
    .select(TRANSACTION_COLUMNS)
    .is('deleted_at', null)
    .gte('date', periodStart)
    .lte('date', periodEnd)
    .order('date', { ascending: true })
    .limit(max);
  if (error) throw error;
  return ((data ?? []) as unknown as TransactionRow[]).map(mapTransactionRow);
};

export async function findImportCandidateTransactions({
  uid,
  periodStart,
  periodEnd,
  maxCandidates,
}: FindImportCandidateTransactionsParams): Promise<Transaction[]> {
  const safeUid = uid.trim();
  if (!safeUid || !isValidIsoDate(periodStart) || !isValidIsoDate(periodEnd) || periodStart > periodEnd) {
    return [];
  }

  try {
    return await queryCandidates(periodStart, periodEnd, resolveMaxCandidates(maxCandidates));
  } catch (error) {
    logSanitizedFirebaseError('import_candidate_search', error);
    return [];
  }
}
