/** P14.1: pure model. Adapters must normalize canonical sources first. */
export type Coverage = 'complete' | 'partial' | 'stale' | 'unavailable';
export type Metric<T> = { state: 'ready'; value: T } | {
  state: 'partial' | 'stale' | 'unavailable' | 'no-base';
};
export type DateISO = string;

export interface CashPositionInput {
  coverage: Coverage;
  /** Cash positions already cleared, excluding credit limits. Negative balances are valid. */
  clearedCents: number;
  /** Disjoint subset of the cleared amount: blocked funds and designated reserves. */
  encumberedCents: number;
}
export type CashEvent =
  | { id: string; date: DateISO; cents: number; kind: 'inflow'; state: 'confirmed' | 'tentative' | 'settled' }
  | { id: string; date: DateISO; cents: number; kind: 'obligation'; state: 'open' | 'settled' };
export interface CashForecastInput {
  coverage: Coverage;
  events: readonly CashEvent[];
  /** Only variable spend not already scheduled. Null means unknown, not zero. */
  unmodeledFutureCentsPerDay: number | null;
}

type Forecast = {
  mode: 'projection' | 'known-bills-only';
  closingCents: number;
  firstNegativeDate: DateISO | null;
};

const ready = <T,>(value: T): Metric<T> => ({ state: 'ready', value });
const notReady = (state: Exclude<Coverage, 'complete'> | 'no-base') => ({ state } as const);

function integer(value: number): number {
  if (!Number.isSafeInteger(value)) throw new RangeError('Expected integer cents in safe range');
  return value;
}

function unsigned(value: number): number {
  if (integer(value) < 0) throw new RangeError('Expected nonnegative cents');
  return value;
}

function dayIndex(date: DateISO): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new RangeError('Expected civil ISO date');
  const ms = Date.parse(date + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== date) throw new RangeError('Invalid civil date');
  return ms / 86_400_000;
}

function isoFromDay(day: number): DateISO {
  return new Date(day * 86_400_000).toISOString().slice(0, 10);
}

/** Exact arithmetic for ratio rounding; halves round away from zero. */
function scaledRatio(numerator: number, denominator: number, scale: number): number {
  const signed = BigInt(integer(numerator)) * BigInt(scale);
  const den = BigInt(integer(denominator));
  const abs = signed < 0n ? -signed : signed;
  const rounded = (abs * 2n + den) / (den * 2n);
  return integer(Number(signed < 0n ? -rounded : rounded));
}

export function calculateCash(
  asOf: DateISO,
  position: CashPositionInput,
  forecast: CashForecastInput,
): { available: Metric<number>; closing: Metric<Forecast> } {
  if (position.coverage !== 'complete') {
    const missing = notReady(position.coverage);
    return { available: missing, closing: missing };
  }
  const available = integer(integer(position.clearedCents) - unsigned(position.encumberedCents));
  if (forecast.coverage !== 'complete') {
    return { available: ready(available), closing: notReady(forecast.coverage) };
  }
  const start = dayIndex(asOf);
  let end = start;
  while (isoFromDay(end + 1).slice(0, 7) === asOf.slice(0, 7)) end++;
  const daily = new Map<number, number>();
  const unique = new Map<string, CashEvent>();
  for (const event of forecast.events) {
    if (!event.id) throw new RangeError('Missing canonical event ID');
    const day = dayIndex(event.date);
    unsigned(event.cents);
    const previous = unique.get(event.id);
    if (previous) {
      if (previous.date !== event.date || previous.kind !== event.kind ||
          previous.cents !== event.cents || previous.state !== event.state) {
        throw new RangeError('Conflicting canonical cash event');
      }
      continue;
    }
    unique.set(event.id, event);
    if (day > end) continue;
    let signed: number;
    if (event.kind === 'inflow' && event.state === 'confirmed' && day >= start) {
      signed = event.cents;
    } else if (event.kind === 'obligation' && event.state === 'open') {
      signed = -event.cents; // includes overdue obligations
    } else {
      continue;
    }
    const due = Math.max(start, day);
    daily.set(due, integer((daily.get(due) ?? 0) + signed));
  }
  const burn = forecast.unmodeledFutureCentsPerDay;
  if (burn !== null) unsigned(burn);
  let running = available;
  let firstNegativeDate: DateISO | null = null; // only closing balances, after all movements of the day
  for (let day = start; day <= end; day++) {
    running = integer(running + (daily.get(day) ?? 0) - (day === start ? 0 : burn ?? 0));
    if (running < 0 && firstNegativeDate === null) firstNegativeDate = isoFromDay(day);
  }
  return {
    available: ready(available),
    closing: ready({ mode: burn === null ? 'known-bills-only' : 'projection', closingCents: running, firstNegativeDate }),
  };
}

type FlowEvent = { kind: 'receipt' | 'payment' | 'internal' | 'investment' | 'loan'; cents: number };

export function calculateCashFlow(coverage: Coverage, entries: readonly FlowEvent[]): Metric<number> {
  if (coverage !== 'complete') return notReady(coverage);
  return ready(entries.reduce((sum, event) => {
    unsigned(event.cents);
    return integer(sum + (event.kind === 'receipt' ? event.cents : event.kind === 'payment' ? -event.cents : 0));
  }, 0));
}

/** Basis points: 1800 means 18.00%. Consumption is already recognized once, net of refunds. */
export function calculateSavings(coverage: Coverage, incomeCents: number, consumptionInterestFeesCents: number): Metric<number> {
  if (coverage !== 'complete') return notReady(coverage);
  if (integer(incomeCents) <= 0) return notReady('no-base');
  return ready(scaledRatio(integer(incomeCents - integer(consumptionInterestFeesCents)), incomeCents, 10_000));
}

export function medianOfThreeCompleteMonths(months: readonly number[]): number | null {
  if (months.length !== 3) return null;
  return [...months].map(unsigned).sort((a, b) => a - b)[1]!;
}

/** Tenths of a month: 34 means 3.4 months. */
export function calculateRunway(coverage: Coverage, reserveCents: number, essentialCents: number | null): Metric<number> {
  if (coverage !== 'complete') return notReady(coverage);
  if (essentialCents === null || unsigned(essentialCents) === 0) return notReady('no-base');
  return ready(scaledRatio(unsigned(reserveCents), essentialCents, 10));
}

export function calculateCommitment(coverage: Coverage, fixedAndDebtCents: number, incomeReferenceCents: number | null): Metric<number> {
  if (coverage !== 'complete') return notReady(coverage);
  if (incomeReferenceCents === null || integer(incomeReferenceCents) <= 0) return notReady('no-base');
  return ready(scaledRatio(unsigned(fixedAndDebtCents), incomeReferenceCents, 10_000));
}

export function calculateNetWorth(
  coverage: Coverage,
  assetsCents: number,
  liabilitiesCents: number,
  closes: { latestCents: number; previousCents: number } | null,
): Metric<{ cents: number; monthChangeCents: number | null; monthChangeBps: number | null }>
  | { state: 'partial'; value: { cents: number; monthChangeCents: null; monthChangeBps: null } } {
  if (coverage !== 'complete' && coverage !== 'partial') return notReady(coverage);
  const cents = integer(unsigned(assetsCents) - unsigned(liabilitiesCents));
  if (coverage === 'partial') {
    // The adapter must not assert full coverage; the presentation calls this "Patrimônio acompanhado".
    return { state: 'partial', value: { cents, monthChangeCents: null, monthChangeBps: null } };
  }
  if (closes === null) return ready({ cents, monthChangeCents: null, monthChangeBps: null });
  const delta = integer(integer(closes.latestCents) - integer(closes.previousCents));
  return ready({
    cents,
    monthChangeCents: delta,
    monthChangeBps: closes.previousCents > 0 && closes.latestCents >= 0 ? scaledRatio(delta, closes.previousCents, 10_000) : null,
  });
}
