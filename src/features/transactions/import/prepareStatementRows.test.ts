import { describe, expect, it, vi } from 'vitest';
import { prepareStatementRows } from './prepareStatementRows';
import { generateTransactionImportHash, normalizeImportTransaction } from '../../../shared/services/LedgerService';
import type { ParsedTransaction } from './importTypes';
import type { Transaction } from '../../../shared/types/transaction';

vi.mock('../../../shared/api/firebase/index', () => ({ db: {} }));

const first = {
  id: 'one', description: 'Padaria fictícia', value_cents: 500, type: 'saida',
  date: '2026-12-01', source: 'csv',
} as ParsedTransaction;
const second = { ...first, id: 'two' };
const accountId = 'conta-a';
const uid = 'user-a';

describe('preparação de ocorrências sem FITID', () => {
  it('reabre apenas a linha não gravada sem renumerar ocorrências', async () => {
    const payload = normalizeImportTransaction({ ...first, accountId })!;
    const extraHash = await generateTransactionImportHash(uid, payload, 2);
    const baseHash = await generateTransactionImportHash(uid, payload);
    const last = { ...second, id: 'stored-extra', accountId, importHash: extraHash } as Transaction;
    const base = { ...first, id: 'stored-base', accountId, importHash: baseHash } as Transaction;
    const incoming = [first, second, { ...first, id: 'three' }];
    const partial = await prepareStatementRows(incoming, [last], accountId, uid);
    expect(partial.fresh).toEqual([first, { ...first, id: 'three', _importOccurrence: 3 }]);
    expect(partial.duplicates).toBe(1);
    const both = await prepareStatementRows(incoming.slice(0, 2), [last, base], accountId, uid);
    expect(both.fresh).toEqual([]);
    expect(both.duplicates).toBe(2);
    const other = await prepareStatementRows(incoming.slice(0, 2), [last, base], 'outra-conta', uid);
    expect(other.fresh).toEqual([first, { ...second, _importOccurrence: 2 }]);
  });

  it('continua descartando uma repetição com FITID e não oferece segunda ocorrência', async () => {
    const parsed = [first, second].map(row => ({ ...row, fitId: 'ficticio' }));
    const result = await prepareStatementRows(parsed, [], accountId, uid);
    expect(result.fresh).toEqual([parsed[0]]);
    expect(result.duplicates).toBe(1);
    expect(result.repeatedIds.size).toBe(0);
  });
});
