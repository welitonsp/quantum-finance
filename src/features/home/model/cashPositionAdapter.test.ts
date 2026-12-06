import { describe, expect, it } from 'vitest';
import { normalizeSettledCash, type AccountCashPolicy } from './cashPositionAdapter';
import { calculateCash } from './homeKpis';

const businessDate = '2026-12-05';
const accounts: AccountCashPolicy[] = [
  { id: 'corrente', treatment: 'spendable', openingDate: '2026-12-01', encumberedCents: 72_000 },
  { id: 'reserva-separada', treatment: 'excluded' },
];
const rows = [
  { account_id: 'corrente', balance_cents: '500000' },
  { account_id: 'reserva-separada', balance_cents: 850_000 },
  { account_id: null, balance_cents: 200_000 },
];
const snapshot = { source: 'reconciled-bank-balance', observedDate: businessDate, rows } as const;
const good = { businessDate, snapshot, accountsComplete: true, accounts };

describe('adaptação da posição de caixa Supabase a partir de resposta sintética', () => {
  it('exclui a reserva separada e os lançamentos sem conta; não desconta a reserva duas vezes', () => {
    const response = normalizeSettledCash(good);
    expect(response.state).toBe('ready');
    if (response.state !== 'ready') throw new Error('expected a complete position');
    expect(calculateCash(businessDate, response.position, {
      coverage: 'partial', events: [], unmodeledFutureCentsPerDay: null,
    })).toEqual({ available: { state: 'ready', value: 428_000 }, closing: { state: 'partial' } });
  });

  it('não usa uma entrada do dia antes de o banco confirmar a liquidação', () => {
    const bankAccount = [{ id: 'corrente', treatment: 'spendable', openingDate: '2026-12-01', encumberedCents: 15_000 }] as const;
    const input = { businessDate, accounts: bankAccount, accountsComplete: true };
    expect(normalizeSettledCash({ ...input, snapshot: { source: 'cash-position-rpc' } }))
      .toEqual({ state: 'partial', reason: 'settlement-unverified' });
    for (const [settledCents, available] of [[100_000, 85_000], [130_000, 115_000]]) {
      const confirmed = normalizeSettledCash({ ...input, snapshot: {
        source: 'reconciled-bank-balance', observedDate: businessDate,
        rows: [{ account_id: 'corrente', balance_cents: settledCents }, { account_id: null, balance_cents: 0 }],
      }});
      expect(confirmed.state).toBe('ready');
      if (confirmed.state !== 'ready') throw new Error('expected a reconciled position');
      expect(calculateCash(businessDate, confirmed.position, { coverage: 'partial', events: [], unmodeledFutureCentsPerDay: null }).available)
        .toEqual({ state: 'ready', value: available });
    }
  });

  it('não usa saldo de abertura como caixa nem aceita posição de dia anterior', () => {
    expect(normalizeSettledCash({ ...good, snapshot: { source: 'opening-fallback' } }))
      .toEqual({ state: 'unavailable', reason: 'not-a-settled-position' });
    expect(normalizeSettledCash({ ...good, snapshot: { ...snapshot, observedDate: '2026-12-04' } }))
      .toEqual({ state: 'stale', reason: 'different-business-date' });
  });

  it('distingue posição parcial de caixa igual a zero', () => {
    expect(normalizeSettledCash({ ...good, accountsComplete: false }))
      .toEqual({ state: 'partial', reason: 'account-scope-incomplete' });
    expect(normalizeSettledCash({ ...good, snapshot: { ...snapshot, rows: [rows[0], rows[2]] } }))
      .toEqual({ state: 'partial', reason: 'cash-rows-incomplete' });
    expect(normalizeSettledCash({ ...good, accounts: [accounts[0]!, { id: 'reserva-separada', treatment: 'unknown' }] }))
      .toEqual({ state: 'partial', reason: 'account-policy-unknown' });
    expect(normalizeSettledCash({ ...good, accounts: [], snapshot: { ...snapshot, rows: [{ account_id: null, balance_cents: 0 }] } }))
      .toEqual({ state: 'ready', position: { coverage: 'complete', clearedCents: 0, encumberedCents: 0 } });
  });

  it('não conta como caixa disponível uma abertura posterior à data consultada', () => {
    const policy = { id: 'corrente', treatment: 'spendable', encumberedCents: 72_000 } as const;
    expect(normalizeSettledCash({ ...good, accounts: [{ ...policy, openingDate: '2026-12-06' }, accounts[1]!] }))
      .toEqual({ state: 'partial', reason: 'opening-after-business-date' });
    expect(normalizeSettledCash({ ...good, accounts: [{ ...policy, openingDate: businessDate }, accounts[1]!] }).state)
      .toBe('ready');
    expect(normalizeSettledCash({ ...good, accounts: [{ ...policy, openingDate: '2026-02-30' }, accounts[1]!] }))
      .toEqual({ state: 'unavailable', reason: 'invalid-source-data' });
  });

  it('rejeita centavos inválidos, duplicatas e bloqueios maiores que o saldo', () => {
    expect(normalizeSettledCash({ ...good, snapshot: { ...snapshot, rows: [...rows, rows[0]] } }))
      .toEqual({ state: 'unavailable', reason: 'invalid-source-data' });
    expect(normalizeSettledCash({ ...good, snapshot: { ...snapshot, rows: [{ ...rows[0], balance_cents: '0.29' }, ...rows.slice(1)] } }))
      .toEqual({ state: 'unavailable', reason: 'invalid-source-data' });
    expect(normalizeSettledCash({ ...good, accounts: [{ id: 'corrente', treatment: 'spendable', openingDate: '2026-12-01', encumberedCents: 500_001 }, accounts[1]!] }))
      .toEqual({ state: 'unavailable', reason: 'invalid-source-data' });
  });
});
