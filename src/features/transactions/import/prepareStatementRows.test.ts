import { describe, expect, it, vi } from 'vitest';
import { prepareStatementRows } from './prepareStatementRows';
import type { ParsedTransaction } from './importTypes';
import type { Transaction } from '../../../shared/types/transaction';

vi.mock('../../../shared/api/firebase/index', () => ({ db: {} }));

const first = {
  id: 'one', description: 'Padaria fictícia', value_cents: 500, type: 'saida',
  date: '2026-12-01', source: 'csv',
} as ParsedTransaction;
const second = { ...first, id: 'two' };
const accountId = 'conta-a';

describe('preparação de ocorrências sem FITID', () => {
  it('mostra ambas as linhas para revisar, sem presumir identidade pelos hashes', () => {
    const stored = { ...first, id: 'saved', accountId, importHash: 'hash-ficticio' } as Transaction;
    const incoming = [first, second];
    const review = prepareStatementRows(incoming, [stored], accountId);
    expect(review.overlaps).toEqual(incoming);
    expect(review.fresh).toEqual([]);
    expect(review.duplicates).toBe(0);
    const other = prepareStatementRows(incoming, [stored], 'outra-conta');
    expect(other.fresh).toEqual([first, { ...second, _importOccurrence: 2 }]);
    expect(other.overlaps).toEqual([]);
  });

  it('mantém a conferência manual e não separa dois FITIDs diferentes como sobreposição', () => {
    const ofx = { ...first, source: 'ofx', fitId: 'novo' } as ParsedTransaction;
    const prior = { ...first, id: 'saved', accountId } as Transaction;
    expect(prepareStatementRows([ofx], [prior], accountId).overlaps).toEqual([ofx]);
    expect(prepareStatementRows([ofx], [{ ...prior, source: 'ofx', fitId: 'anterior' }], accountId).fresh).toEqual([ofx]);
    expect(prepareStatementRows([ofx], [{ ...prior, source: 'manual' }], accountId).fresh).toEqual([ofx]);
    expect(prepareStatementRows([first], [{ ...prior, source: 'ofx', fitId: 'anterior', isDeleted: true }], accountId).overlaps).toEqual([first]);
    expect(prepareStatementRows([first], [{ ...prior, type: 'entrada' }], accountId).fresh).toEqual([first]);
  });

  it('continua descartando uma repetição com FITID e não oferece segunda ocorrência', () => {
    const parsed = [first, second].map(row => ({ ...row, fitId: 'ficticio' }));
    const result = prepareStatementRows(parsed, [], accountId);
    expect(result.fresh).toEqual([parsed[0]]);
    expect(result.duplicates).toBe(1);
    expect(result.repeatedIds.size).toBe(0);
  });
});
