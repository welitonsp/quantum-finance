import { beforeEach, describe, expect, it, vi } from 'vitest';

const rpc = vi.fn();
let sessionUid = 'u1';
vi.mock('../../api/supabase/client', () => ({
  getSupabase: () => ({ rpc, auth: { getSession: async () => ({ data: { session: { user: { id: sessionUid } } } }) } }),
}));
vi.mock('../../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { parseCopy, restoreCopySupabase, RestoreIncompleteError } from './restoreCopySupabase';

const copy = (collections: Record<string, unknown>, extra = {}) => JSON.stringify({
  formatVersion: 1, purpose: 'data_portability', exportedAt: '2026-12-25T10:00:00Z', uid_hash: 'abc', unavailableCollections: [], collections, ...extra,
});

beforeEach(() => { rpc.mockReset(); sessionUid = 'u1'; });

describe('parseCopy', () => {
  it('põe contas antes dos lançamentos e diz o que não volta', () => {
    const plan = parseCopy(copy({ transactions: [{ id: 't' }], accounts: [{ id: 'a' }], goals: [], transaction_history: [{ id: 1 }], groups: [] }, { unavailableCollections: ['debts'] }), 'abc');
    expect(plan.tables.map(t => t.table)).toEqual(['accounts', 'transactions']);
    expect(plan).toMatchObject({ notRestored: ['transaction_history'], missingInCopy: ['debts'], sameAccount: true });
    expect(parseCopy(copy({ accounts: [{}] }), 'outra').sameAccount).toBe(false);
  });

  it.each([
    ['texto solto', 'olá'], ['outro JSON', '{"a":1}'], ['versão futura', copy({ accounts: [{}] }, { formatVersion: 2 })],
    ['linhas que não são registros', copy({ accounts: ['x'] })], ['cópia vazia', copy({ accounts: [] })],
  ])('recusa %s', (_name, content) => {
    expect(() => parseCopy(content, 'abc')).toThrow();
  });
});

describe('restoreCopySupabase', () => {
  const plan = parseCopy(copy({ accounts: [{ id: 'a' }], transactions: Array.from({ length: 501 }, (_, i) => ({ id: String(i) })) }), 'abc');

  it('manda em lotes de 500 e soma só o que voltou', async () => {
    rpc.mockResolvedValueOnce({ data: 0, error: null }).mockResolvedValueOnce({ data: 40, error: null }).mockResolvedValueOnce({ data: 1, error: null });
    const progress = vi.fn();
    expect(await restoreCopySupabase('u1', plan, progress)).toEqual({ accounts: 0, transactions: 41 });
    expect(rpc.mock.calls.map(([name, args]) => [name, args.p_table, args.p_rows.length]))
      .toEqual([['restore_copy_rows', 'accounts', 1], ['restore_copy_rows', 'transactions', 500], ['restore_copy_rows', 'transactions', 1]]);
    expect(progress).toHaveBeenLastCalledWith({ done: 502, total: 502 });
  });

  it('para no primeiro erro e informa o que já voltou', async () => {
    rpc.mockResolvedValueOnce({ data: 1, error: null }).mockResolvedValueOnce({ data: null, error: { code: '22023' } });
    const error = await restoreCopySupabase('u1', plan).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RestoreIncompleteError);
    expect(error).toMatchObject({ table: 'transactions', restored: { accounts: 1 } });
    expect(rpc).toHaveBeenCalledTimes(2);
  });

  it('não grava se outra pessoa entrou no meio', async () => {
    sessionUid = 'u2';
    await expect(restoreCopySupabase('u1', plan)).rejects.toBeInstanceOf(RestoreIncompleteError);
    expect(rpc).not.toHaveBeenCalled();
  });
});
