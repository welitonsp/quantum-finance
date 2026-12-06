import type { CashPositionInput, DateISO } from './homeKpis';

/** Policy belongs to the caller. Cash/investment type names alone do not prove availability. */
export type AccountCashPolicy =
  | { id: string; treatment: 'spendable'; openingDate: DateISO; encumberedCents: number }
  | { id: string; treatment: 'excluded' | 'unknown' };

export type CashPositionSource =
  | { source: 'reconciled-bank-balance'; observedDate: DateISO; rows: unknown }
  | { source: 'cash-position-rpc' | 'opening-fallback' | 'unavailable' };

export type NormalizedPosition =
  | { state: 'ready'; position: CashPositionInput & { coverage: 'complete' } }
  | { state: 'stale'; reason: 'different-business-date' }
  | { state: 'partial'; reason: 'account-scope-incomplete' | 'account-policy-unknown' | 'cash-rows-incomplete' | 'opening-after-business-date' | 'settlement-unverified' }
  | { state: 'unavailable'; reason: 'not-a-settled-position' | 'invalid-source-data' };

function civilDate(date: unknown): date is DateISO {
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

function safeCents(raw: unknown): number | null {
  const cents = typeof raw === 'number' ? raw : typeof raw === 'string' && /^-?\d+$/.test(raw) ? Number(raw) : NaN;
  return Number.isSafeInteger(cents) ? cents : null;
}

/**
 * This adapter never reads the database. The caller must provide a reconciled
 * balance that excludes pending movements and is gross of the documented holds.
 * A ledger RPC alone cannot prove settled funds, even with complete account rows.
 */
export function normalizeSettledCash({
  businessDate, snapshot, accountsComplete, accounts,
}: {
  businessDate: DateISO;
  snapshot: CashPositionSource;
  accountsComplete: boolean;
  accounts: readonly AccountCashPolicy[];
}): NormalizedPosition {
  if (snapshot.source === 'cash-position-rpc') return { state: 'partial', reason: 'settlement-unverified' };
  if (snapshot.source !== 'reconciled-bank-balance') return { state: 'unavailable', reason: 'not-a-settled-position' };
  if (!civilDate(businessDate) || !civilDate(snapshot.observedDate)) {
    return { state: 'unavailable', reason: 'invalid-source-data' };
  }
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
    // The RPC can still return the opening amount if queried before its date.
    // Refuse to present it as usable cash on that earlier date.
    if (!civilDate(policy.openingDate)) return { state: 'unavailable', reason: 'invalid-source-data' };
    if (policy.openingDate > businessDate) return { state: 'partial', reason: 'opening-after-business-date' };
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
