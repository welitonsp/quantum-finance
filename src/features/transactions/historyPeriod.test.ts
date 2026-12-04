import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import { filterTransactionsByPeriod, periodBounds } from './historyPeriod';

const tx = (id: string, date: string) => ({ id, date }) as unknown as Transaction;
const list = [tx('a', '2025-12-31'), tx('b', '2026-01-01'), tx('c', '2026-06-15T10:00:00'), tx('d', '2026-12-31'), tx('e', '2027-01-01'), tx('f', '')];
const ids = (txs: Transaction[]) => txs.map(t => t.id);

describe('historyPeriod', () => {
  it('ano inteiro inclui 1º de janeiro e 31 de dezembro', () => {
    expect(ids(filterTransactionsByPeriod(list, { kind: 'year', year: 2026 }))).toEqual(['b', 'c', 'd']);
  });

  it('intervalo de/até é inclusivo e aceita um lado só', () => {
    expect(ids(filterTransactionsByPeriod(list, { kind: 'range', from: '2026-01-01', to: '2026-06-15' }))).toEqual(['b', 'c']);
    expect(ids(filterTransactionsByPeriod(list, { kind: 'range', from: '2026-12-31', to: '' }))).toEqual(['d', 'e']);
    expect(ids(filterTransactionsByPeriod(list, { kind: 'range', from: '', to: '2025-12-31' }))).toEqual(['a']);
  });

  it('intervalo invertido não mostra nada', () => {
    expect(periodBounds({ kind: 'range', from: '2026-12-01', to: '2026-01-01' })).toBeNull();
    expect(filterTransactionsByPeriod(list, { kind: 'range', from: '2026-12-01', to: '2026-01-01' })).toEqual([]);
  });

  it('tudo mostra todos os lançamentos com data', () => {
    expect(ids(filterTransactionsByPeriod(list, { kind: 'all' }))).toEqual(['a', 'b', 'c', 'd', 'e']);
  });
});
