export type CashScope =
  | { state: 'incomplete' }
  | { state: 'complete'; accounts: readonly (
      | { id: string; use: 'daily-cash'; revision: string }
      | { id: string; use: 'excluded' | 'unknown' }
    )[] };

type ConfirmedAmount =
  | { kind: 'available-after-holds'; cents: number }
  | { kind: 'settled-before-holds'; cents: number; holdCents: number };

export interface ManualCashConfirmation {
  source: 'manual-statement';
  accountId: string;
  observedAt: string;
  revision: string;
  currency: 'BRL';
  excludesCredit: boolean;
  amount: ConfirmedAmount;
}

type CashVerification =
  | { state: 'confirmed'; cents: number; oldestAt: string; newestAt: string }
  | { state: 'unconfirmed'; reason: 'scope' | 'no-cash-accounts' | 'missing' | 'expired' | 'changed' | 'includes-credit' | 'invalid' };

const unconfirmed = (reason: Extract<CashVerification, {state:'unconfirmed'}>['reason']): CashVerification => ({
  state: 'unconfirmed', reason,
});

/** Parse an explicit pt-BR decimal string, not a floating-point currency value. */
export function parseManualBRL(input: string): number | null {
  const raw = input.trim();
  if (!/^-?(?:\d+|\d{1,3}(?:\.\d{3})+(?=,))(?:,\d{1,2})?$/.test(raw)) return null;
  const [whole = '0', fraction = ''] = raw.replace(/^-/, '').replace(/\./g, '').split(',');
  // Limit digits before constructing bigint; this is a form, not an arbitrary-precision API.
  if (whole.length > 14) return null;
  const integer = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  if (integer > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return raw.startsWith('-') && integer !== 0n ? -Number(integer) : Number(integer);
}

function utcInstant(value: string): number {
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value ? time : NaN;
}

/**
 * A manually checked snapshot is not a live bank feed. A confirmation is valid
 * only for the current civil day, before any newly known change for that account.
 * The caller owns the scope and must invalidate revisions when inputs change.
 */
export function evaluateManualCash({
  scope, confirmations, now, timeZone,
}: {
  scope: CashScope;
  confirmations: readonly ManualCashConfirmation[];
  now: string;
  timeZone: string;
}): CashVerification {
  if (scope.state !== 'complete') return unconfirmed('scope');
  const nowMs = utcInstant(now);
  if (!Number.isFinite(nowMs)) return unconfirmed('invalid');
  let dates: Intl.DateTimeFormat;
  try {
    dates = new Intl.DateTimeFormat('en', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' });
  } catch {
    return unconfirmed('invalid');
  }
  const ids = new Set<string>();
  const cash = new Map<string, string>();
  for (const account of scope.accounts) {
    if (account.id.trim() === '' || ids.has(account.id)) return unconfirmed('invalid');
    ids.add(account.id);
    if (account.use === 'unknown') return unconfirmed('scope');
    if (account.use === 'daily-cash') {
      if (!account.revision.trim()) return unconfirmed('scope');
      cash.set(account.id, account.revision);
    }
  }
  if (cash.size === 0) return unconfirmed('no-cash-accounts');
  const byId = new Map<string, ManualCashConfirmation>();
  for (const row of confirmations) {
    if (!ids.has(row.accountId) || byId.has(row.accountId)) return unconfirmed('invalid');
    byId.set(row.accountId, row);
  }
  let total = 0n;
  let oldest = nowMs;
  let newest = -Infinity;
  for (const [id, revision] of cash) {
    const row = byId.get(id);
    if (!row) return unconfirmed('missing');
    if (row.source !== 'manual-statement' || row.currency !== 'BRL') return unconfirmed('invalid');
    const at = utcInstant(row.observedAt);
    if (!Number.isFinite(at) || at > nowMs) return unconfirmed('invalid');
    if (dates.format(at) !== dates.format(nowMs)) return unconfirmed('expired');
    if (row.revision !== revision) return unconfirmed('changed');
    if (row.excludesCredit !== true) return unconfirmed('includes-credit');
    const amount = row.amount;
    if (!Number.isSafeInteger(amount.cents)) return unconfirmed('invalid');
    if (amount.kind === 'settled-before-holds') {
      if (!Number.isSafeInteger(amount.holdCents)
        || amount.holdCents < 0 || amount.holdCents > Math.max(amount.cents, 0)) {
        return unconfirmed('invalid');
      }
      total += BigInt(amount.cents) - BigInt(amount.holdCents);
    } else if (amount.kind === 'available-after-holds') {
      total += BigInt(amount.cents);
    } else {
      return unconfirmed('invalid');
    }
    oldest = Math.min(oldest, at);
    newest = Math.max(newest, at);
  }
  if (total < -BigInt(Number.MAX_SAFE_INTEGER) || total > BigInt(Number.MAX_SAFE_INTEGER)) {
    return unconfirmed('invalid');
  }
  return {
    state: 'confirmed', cents: Number(total),
    oldestAt: new Date(oldest).toISOString(), newestAt: new Date(newest).toISOString(),
  };
}
