import { describe, expect, it } from 'vitest';
import { evaluateManualCash, parseManualBRL, type CashScope, type ManualCashConfirmation } from './manualCashConfirmation';

const observedAt = '2026-12-05T19:00:00.000Z';
const now = '2026-12-05T19:20:00.000Z';
const timeZone = 'America/Sao_Paulo';
const scope = { state: 'complete', accounts: [
  { id: 'principal', use: 'daily-cash', revision: 'r1' },
  { id: 'reserva', use: 'excluded' },
] } satisfies CashScope;
const row = {
  source: 'manual-statement', accountId: 'principal', observedAt, revision: 'r1',
  currency: 'BRL', excludesCredit: true, amount: { kind: 'available-after-holds', cents: 85_000 },
} satisfies ManualCashConfirmation;
const args = { scope, confirmations: [row], now, timeZone };

describe('conferência manual de caixa', () => {
  it('não desconta o bloqueio duas vezes quando o extrato já informa o saldo disponível', () => {
    expect(evaluateManualCash(args)).toEqual({ state: 'confirmed', cents: 85_000, oldestAt: observedAt, newestAt: observedAt });
    expect(evaluateManualCash({ ...args, confirmations: [{ ...row, amount: {
      kind: 'settled-before-holds', cents: 100_000, holdCents: 15_000,
    }}] })).toEqual(evaluateManualCash(args));
  });

  it('não usa saldo de contas segregadas e não agrega nominal de limite', () => {
    expect(evaluateManualCash({ ...args, confirmations: [row, {
      ...row, accountId: 'reserva', amount: { kind: 'available-after-holds', cents: 300_000 },
    }] })).toEqual(evaluateManualCash(args));
    expect(evaluateManualCash({ ...args, confirmations: [{ ...row, excludesCredit: false }] }))
      .toEqual({ state: 'unconfirmed', reason: 'includes-credit' });
  });

  it('não divulga somas parciais quando uma conta falta ou não foi classificada', () => {
    expect(evaluateManualCash({ ...args, confirmations: [] })).toEqual({ state: 'unconfirmed', reason: 'missing' });
    expect(evaluateManualCash({ ...args, scope: { state: 'incomplete' } })).toEqual({ state: 'unconfirmed', reason: 'scope' });
    expect(evaluateManualCash({ ...args, scope: { state: 'complete', accounts: [
      ...scope.accounts, { id: 'outra', use: 'unknown' },
    ] }})).toEqual({ state: 'unconfirmed', reason: 'scope' });
    expect(evaluateManualCash({ ...args, scope: { state: 'complete', accounts: [
      { id: 'reserva', use: 'excluded' },
    ] }})).toEqual({ state: 'unconfirmed', reason: 'no-cash-accounts' });
  });

  it('expira na virada local, não na virada UTC, e invalida movimentação posterior conhecida', () => {
    const nearMidnight = { ...row, observedAt: '2026-12-06T02:59:00.000Z' };
    expect(evaluateManualCash({ ...args, confirmations: [nearMidnight], now: '2026-12-06T02:59:59.000Z' }).state)
      .toBe('confirmed');
    expect(evaluateManualCash({ ...args, confirmations: [nearMidnight], now: '2026-12-06T03:00:00.000Z' }))
      .toEqual({ state: 'unconfirmed', reason: 'expired' });
    expect(evaluateManualCash({ ...args, confirmations: [{ ...row, revision: 'r0' }] }))
      .toEqual({ state: 'unconfirmed', reason: 'changed' });
  });

  it('separa saldo zero e negativo de dados indisponíveis', () => {
    for (const [cents, reason] of [[0, 'confirmed'], [-5000, 'confirmed']] as const) {
      expect(evaluateManualCash({ ...args, confirmations: [{ ...row, amount: {
        kind: 'available-after-holds', cents,
      }}] })).toEqual({ state: reason, cents, oldestAt: observedAt, newestAt: observedAt });
    }
  });

  it('mostra o intervalo de conferência quando há duas contas', () => {
    expect(evaluateManualCash({ ...args, scope: { state: 'complete', accounts: [
      ...scope.accounts, { id: 'outra', use: 'daily-cash', revision: 'r2' },
    ] }, confirmations: [row, { ...row, accountId: 'outra', revision: 'r2', observedAt: now, amount: {
      kind: 'available-after-holds', cents: -2_000,
    }}] })).toEqual({ state: 'confirmed', cents: 83_000, oldestAt: observedAt, newestAt: now });
  });

  it('rejeita duplicatas, datas impossíveis, futuro, bloqueio inválido e inteiro inseguro', () => {
    const invalidRows: ManualCashConfirmation[][] = [
      [row, row], [{ ...row, observedAt: '2026-11-31T19:00:00.000Z' }],
      [{ ...row, observedAt: '2026-12-05T20:00:00.000Z' }],
      [{ ...row, amount: { kind: 'settled-before-holds', cents: 10, holdCents: 11 } }],
      [{ ...row, amount: { kind: 'available-after-holds', cents: Number.MAX_SAFE_INTEGER + 1 } }],
    ];
    for (const confirmations of invalidRows) {
      expect(evaluateManualCash({ ...args, confirmations })).toEqual({ state: 'unconfirmed', reason: 'invalid' });
    }
  });
});

describe('centavos pt-BR', () => {
  it.each([
    ['1.234,56', 123456], ['-12,34', -1234], ['0', 0], ['1234,5', 123450], [' -0,00 ', 0],
    ['1.234', null], ['1,234', null], ['1,234.00', null], ['R$ 10,00', null], ['1e3', null], ['', null],
    ['90071992547409,91', Number.MAX_SAFE_INTEGER], ['90071992547409,92', null],
  ])('interpreta %s de forma inequívoca', (raw, expected) => {
    expect(parseManualBRL(raw)).toBe(expected);
  });
});
