import type { CashPositionInput, DateISO } from './homeKpis';

/** Policy belongs to the caller. Cash/investment type names alone do not prove availability. */
export type AccountCashPolicy =
  | { id: string; treatment: 'spendable'; encumberedCents: number }
  | { id: string; treatment: 'excluded' | 'unknown' };

export type CashPositionSource =
  | { source: 'cash-position-rpc'; observedDate: DateISO; rows: unknown }
  | { source: 'opening-fallback' | 'unavailable' };

export type NormalizedPosition =
  | { state: 'ready'; position: CashPositionInput & { coverage: 'complete' } }
  | { state: 'stale'; reason: 'different-business-date' }
  | { state: 'partial'; reason: 'account-scope-incomplete' | 'account-policy-unknown' | 'cash-rows-incomplete' }
  | { state: 'unavailable'; reason: 'not-a-settled-position' | 'invalid-source-data' };

function safeCents(raw: unknown): number | null {
  const cents = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(cents) ? cents : null;
}

/**
 * This adapter never reads the database. Normalize the raw result of an explicitly
 * successful Supabase RPC; a legacy balance or opening fallback is not today's cash.
 */
export function normalizeSettledCash({
  businessDate, snapshot, accountsComplete, accounts,
}: {
  businessDate: DateISO;
  snapshot: CashPositionSource;
  accountsComplete: boolean;
  accounts: readonly AccountCashPolicy[];
}): NormalizedPosition {
  if (snapshot.source !== 'cash-position-rpc') return { state: 'unavailable', reason: 'not-a-settled-position' };
  if (snapshot.observedDate !== businessDate) return { state: 'stale', reason: 'different-business-date' };
  if (!accountsComplete) return { state: 'partial', reason: 'account-scope-incomplete' };
  if (!Array.isArray(snapshot.rows)) return { state: 'unavailable', reason: 'invalid-source-data' };

  const policies = new Map<string, AccountCashPolicy>();
  for (const account of accounts) {
    if (!account.id || policies.has(account.id)) return { state: 'unavailable', reason: 'invalid-source-data' };
    policies.set(account.id, account);
  }

  const positions = new Map<string, number>();
  let observedUnassigned = false;
  for (const raw of snapshot.rows as unknown[]) {
    if (typeof raw !== 'object' || raw === null) return { state: 'unavailable', reason: 'invalid-source-data' };
    const row = raw as { account_id?: unknown; balance_cents?: unknown };
    const cents = safeCents(row.balance_cents);
    if (cents === null) return { state: 'unavailable', reason: 'invalid-source-data' };
    if (row.account_id === null && !observedUnassigned) {
      observedUnassigned = true; // Unassigned movements are never counted as bank cash.
      continue;
    }
    if (typeof row.account_id !== 'string' || positions.has(row.account_id)) {
      return { state: 'unavailable', reason: 'invalid-source-data' };
    }
    if (!policies.has(row.account_id)) return { state: 'partial', reason: 'account-scope-incomplete' };
    positions.set(row.account_id, cents);
  }
  if (!observedUnassigned || positions.size !== policies.size) return { state: 'partial', reason: 'cash-rows-incomplete' };

  let clearedCents = 0;
  let encumberedCents = 0;
  for (const [id, policy] of policies) {
    if (policy.treatment === 'unknown') return { state: 'partial', reason: 'account-policy-unknown' };
    if (policy.treatment !== 'spendable') continue;
    const cents = positions.get(id)!; // Full row coverage above.
    const held = safeCents(policy.encumberedCents);
    if (held === null || held < 0 || held > Math.max(0, cents)) return { state: 'unavailable', reason: 'invalid-source-data' };
    clearedCents += cents;
    encumberedCents += held;
    if (safeCents(clearedCents) === null || safeCents(encumberedCents) === null) {
      return { state: 'unavailable', reason: 'invalid-source-data' };
    }
  }
  return { state: 'ready', position: { coverage: 'complete', clearedCents, encumberedCents } };
}
