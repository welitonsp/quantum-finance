import { describe, it, expect } from 'vitest';
import { parseStatementBalance } from './reconciliationSupabase';

describe('parseStatementBalance', () => {
  it('converte a linha da RPC (bigint chega como string)', () => {
    expect(parseStatementBalance([{
      opening_date: '2024-12-03', opening_cents: '1234567', linked_count: 767, adjustment_cents: '-500',
    }])).toEqual({ openingDate: '2024-12-03', openingCents: 1234567, linkedCount: 767, adjustmentCents: -500 });
  });

  it('devolve null para resposta vazia ou sem data', () => {
    expect(parseStatementBalance([])).toBeNull();
    expect(parseStatementBalance(null)).toBeNull();
    expect(parseStatementBalance({ opening_cents: 1 })).toBeNull();
  });

  it('contagem inválida vira zero', () => {
    expect(parseStatementBalance({ opening_date: '2026-01-01', opening_cents: 0, linked_count: -3, adjustment_cents: 0 })?.linkedCount).toBe(0);
  });
});
