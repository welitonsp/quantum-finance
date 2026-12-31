import { describe, it, expect, vi, beforeEach } from 'vitest';

type Result = { data: unknown; error: unknown };
const calls: Array<{ op: string; args: unknown[] }> = [];
/** Respostas consumidas em ordem, uma por consulta concluída. */
let results: Array<Result | Promise<Result>> = [];
const next = (fallback: unknown = []): Promise<Result> => Promise.resolve(results.shift() ?? { data: fallback, error: null });

function builder() {
  const b: Record<string, unknown> = {};
  // Sem resposta combinada, o UPDATE devolve as linhas pedidas, como o banco.
  let updating = false;
  let updated: unknown[] = [];
  const record = (op: string) => (...args: unknown[]) => {
    calls.push({ op, args });
    if (op === 'update') updating = true;
    if (updating && op === 'in' && args[0] === 'id') updated = (args[1] as string[]).map(id => ({ id }));
    return b;
  };
  for (const op of ['select', 'insert', 'update', 'eq', 'in', 'is', 'order', 'ilike', 'gte', 'lte', 'lt', 'gt', 'limit', 'range', 'abortSignal']) b[op] = record(op);
  b['single'] = () => next();
  b['maybeSingle'] = () => next();
  b['then'] = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => next(updated).then(res, rej);
  return b;
}

const channel: { on: ReturnType<typeof vi.fn>; subscribe: ReturnType<typeof vi.fn> } = {
  on: vi.fn(() => channel),
  subscribe: vi.fn(() => channel),
};
const client = {
  from: vi.fn((table: string) => { calls.push({ op: 'from', args: [table] }); return builder(); }),
  channel: vi.fn(() => channel),
  rpc: vi.fn((fn: string, args: unknown) => { calls.push({ op: 'rpc', args: [fn, args] }); return next((args as { p_ids?: string[] } | undefined)?.p_ids?.length); }),
  removeChannel: vi.fn(() => Promise.resolve()),
};

vi.mock('../../api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { savedIdsOf } from '../../lib/partialBatch';
import {
  escapeLike,
  mapSupabaseErrorCode,
  transactionGatewaySupabase as gateway,
  mapTransactionRow,
  REALTIME_DEBOUNCE_MS,
  toTransactionColumns,
  transactionRepoSupabase as repo,
  FULL_HISTORY_BLOCK,
  listTransactionsInPeriodForDedupe,
  type TransactionRow,
  MAX_IMPORT_ROWS,
} from './transactionRepoSupabase';

const baseRow: TransactionRow = {
  id: 't1', description: 'Mercado', value_cents: '12345', type: 'saida', category: 'Alimentação',
  date: '2026-11-10', account_id: 'a1', card_id: null, from_account_id: null, to_account_id: null,
  installment_group_id: null, installment_index: null, installment_count: null,
  installment_total_cents: null, is_recurring: false, tags: ['casa'], source: 'manual', fit_id: null,
  import_hash: null, competencia: null, paid_invoice_month: null, reconciliation_status: null,
  reconciled_at: null, deleted_at: null, created_at: '2026-11-10T12:00:00Z', updated_at: '2026-11-10T12:00:00Z',
};

beforeEach(() => {
  calls.length = 0;
  results = [];
  vi.clearAllMocks();
});

describe('mapTransactionRow', () => {
  it('converte para o formato do app com centavos inteiros', () => {
    expect(mapTransactionRow(baseRow)).toEqual({
      id: 't1', description: 'Mercado', value_cents: 12345, value: 123.45, schemaVersion: 2,
      type: 'saida', category: 'Alimentação', date: '2026-11-10', isRecurring: false, tags: ['casa'],
      source: 'manual', accountId: 'a1',
      createdAt: Date.parse('2026-11-10T12:00:00Z'), updatedAt: Date.parse('2026-11-10T12:00:00Z'),
    });
  });

  it('parcelas, fatura e exclusão lógica', () => {
    const tx = mapTransactionRow({
      ...baseRow, card_id: 'c1', installment_group_id: 'g1', installment_index: 2, installment_count: 3,
      installment_total_cents: 30000, competencia: '2026-12', paid_invoice_month: '2026-11',
      deleted_at: '2026-11-11T00:00:00Z',
    });
    expect(tx).toMatchObject({
      cardId: 'c1', installmentGroupId: 'g1', installmentIndex: 2, installmentCount: 3,
      installmentTotalCents: 30000, competencia: '2026-12', paidInvoiceMonth: '2026-11', isDeleted: true,
    });
  });
});

describe('toTransactionColumns', () => {
  it('traduz campos e descarta os que só existem no Firestore', () => {
    expect(toTransactionColumns({
      description: 'Uber', descriptionLower: 'uber', value_cents: 2500, schemaVersion: 2, type: 'saida',
      category: 'Transporte', date: '2026-11-12', account: 'Nubank', accountId: '', cardId: 'c1',
      isRecurring: false, uid: 'x', _lastOpId: 'y', paidInvoiceMonth: '2026-11',
    })).toEqual({
      description: 'Uber', value_cents: 2500, type: 'saida', category: 'Transporte', date: '2026-11-12',
      account_id: null, card_id: 'c1', is_recurring: false, paid_invoice_month: '2026-11',
    });
  });

  it('isDeleted vira deleted_at', () => {
    expect(toTransactionColumns({ isDeleted: false })).toEqual({ deleted_at: null });
    expect(toTransactionColumns({ isDeleted: true, deletedAt: 0 })).toEqual({ deleted_at: '1970-01-01T00:00:00.000Z' });
  });
});

describe('transactionRepoSupabase', () => {
  it('getTransactions lê só as ativas, mais recentes primeiro', async () => {
    results = [{ data: [baseRow], error: null }];
    const txs = await repo.getTransactions('u1');
    expect(txs).toHaveLength(1);
    expect(calls).toContainEqual({ op: 'is', args: ['deleted_at', null] });
    expect(calls).toContainEqual({ op: 'order', args: ['created_at', { ascending: false }] });
  });

  it('getTransactions lê o histórico inteiro em blocos, sem parar no limite do servidor', async () => {
    const bloco = (n: number, off: number) =>
      Array.from({ length: n }, (_, i) => ({ ...baseRow, id: `t${off + i}` }));
    results = [
      { data: bloco(FULL_HISTORY_BLOCK, 0), error: null },
      { data: bloco(FULL_HISTORY_BLOCK, FULL_HISTORY_BLOCK), error: null },
      { data: bloco(3, 2 * FULL_HISTORY_BLOCK), error: null },
    ];
    const txs = await repo.getTransactions('u1');
    expect(txs).toHaveLength(2 * FULL_HISTORY_BLOCK + 3);
    const ranges = calls.filter(c => c.op === 'range').map(c => c.args);
    expect(ranges).toEqual([
      [0, FULL_HISTORY_BLOCK - 1],
      [FULL_HISTORY_BLOCK, 2 * FULL_HISTORY_BLOCK - 1],
      [2 * FULL_HISTORY_BLOCK, 3 * FULL_HISTORY_BLOCK - 1],
    ]);
    expect(calls).toContainEqual({ op: 'order', args: ['id', { ascending: false }] });
  });

  it('cria transação validada e sem user_id', async () => {
    results = [{ data: { id: 'new' }, error: null }];
    const id = await repo.createManualTransactionWithHistory('u1', {
      description: 'Café', value_cents: 850 as never, type: 'saida', category: 'Alimentação', date: '2026-11-12',
    });
    expect(id).toBe('new');
    const insert = calls.find(c => c.op === 'insert')!.args[0] as Record<string, unknown>;
    expect(insert).toMatchObject({ description: 'Café', value_cents: 850, type: 'saida', source: 'manual' });
    expect(insert).not.toHaveProperty('user_id');
    expect(insert).not.toHaveProperty('descriptionLower');
  });

  it('reenvio com o mesmo id da fila offline devolve a linha já gravada', async () => {
    const txId = '6f1c2a8e-1b2c-4d3e-8f90-123456789abc';
    results = [
      { data: null, error: { code: '23505' } },
      { data: { id: txId }, error: null },
    ];
    const id = await repo.createManualTransactionWithHistory('u1', {
      description: 'Café', value_cents: 850 as never, type: 'saida', category: 'Alimentação', date: '2026-11-12',
    }, txId);
    expect(id).toBe(txId);
    const insert = calls.find(c => c.op === 'insert')!.args[0] as Record<string, unknown>;
    expect(insert).toMatchObject({ id: txId, idempotency_key: txId });
    expect(calls).toContainEqual({ op: 'eq', args: ['idempotency_key', txId] });
  });

  it('valor inválido é recusado antes de ir ao banco', async () => {
    await expect(repo.createManualTransactionWithHistory('u1', { description: '', value_cents: 0 as never }))
      .rejects.toThrow();
    expect(calls.find(c => c.op === 'insert')).toBeUndefined();
  });

  it('update e exclusão lógica', async () => {
    await repo.updateTransactionWithHistory('u1', 't1', { category: 'Lazer' });
    expect(calls).toContainEqual({ op: 'update', args: [{ category: 'Lazer' }] });
    calls.length = 0;
    await repo.softDeleteTransactionWithHistory('u1', 't1');
    const upd = calls.find(c => c.op === 'update')!.args[0] as Record<string, unknown>;
    expect(typeof upd['deleted_at']).toBe('string');
    expect(calls).toContainEqual({ op: 'eq', args: ['id', 't1'] });
  });

  it('erro do banco vira mensagem amigável', async () => {
    results = [{ data: null, error: { code: '42501', message: 'permission denied' } }];
    await expect(repo.updateTransactionWithHistory('u1', 't1', { category: 'Lazer' }))
      .rejects.toThrow('Não foi possível atualizar a transação.');
  });

  it('desfazer lote agrupa por categoria anterior e grava UNDO pela RPC', async () => {
    results = [{ data: ['a', 'b', 'c'].map(id => ({ id, category: 'Casa' })), error: null }];
    await repo.batchUndoBulkUpdateTransactionsWithHistory('u1', [
      { id: 'a', oldCategory: 'Lazer' }, { id: 'b', oldCategory: 'Lazer' }, { id: 'c', oldCategory: 'Saúde' },
    ]);
    expect(calls).toContainEqual({ op: 'rpc', args: ['update_transactions_with_origin',
      { p_ids: ['a', 'b'], p_patch: { category: 'Lazer' }, p_origin: 'bulk_undo' }] });
    expect(calls).toContainEqual({ op: 'rpc', args: ['update_transactions_with_origin',
      { p_ids: ['c'], p_patch: { category: 'Saúde' }, p_origin: 'bulk_undo' }] });
  });

  it('edição em lote usa origem bulk; edição da IA usa origem ai; manual é UPDATE direto', async () => {
    await repo.batchUpdateTransactionsWithHistory('u1', [{ id: 'a', oldCategory: 'Outros' }], { category: 'Lazer' }, 'c1');
    expect(calls).toContainEqual({ op: 'rpc', args: ['update_transactions_with_origin',
      { p_ids: ['a'], p_patch: { category: 'Lazer' }, p_origin: 'bulk' }] });
    calls.length = 0;
    await repo.updateTransactionWithHistory('u1', 't1', { category: 'Saúde' }, { origin: 'ai' });
    expect(calls).toContainEqual({ op: 'rpc', args: ['update_transactions_with_origin',
      { p_ids: ['t1'], p_patch: { category: 'Saúde' }, p_origin: 'ai' }] });
    calls.length = 0;
    await repo.updateTransactionWithHistory('u1', 't1', { category: 'Saúde' });
    expect(calls.find(c => c.op === 'rpc')).toBeUndefined();
    expect(calls).toContainEqual({ op: 'update', args: [{ category: 'Saúde' }] });
  });

  it('exclusão grande que falha no segundo bloco diz quais já saíram e manda recarregar', async () => {
    const onNext = vi.fn();
    const stop = gateway.subscribeWindow('u1', {}, onNext, vi.fn());
    await vi.waitFor(() => expect(onNext).toHaveBeenCalledTimes(1));
    results = [{ data: null, error: null }, { data: null, error: { message: 'timeout' } }];
    const ids = Array.from({ length: 450 }, (_, i) => `id-${i}`);
    const error = await repo.deleteBatchTransactionsWithHistory('u1', ids.map(id => ({ id }) as never)).catch((e: unknown) => e);
    expect(savedIdsOf(error)).toEqual(ids.slice(0, 200));
    expect(calls.filter(c => c.op === 'update')).toHaveLength(2);
    await vi.waitFor(() => expect(onNext).toHaveBeenCalledTimes(2));
    stop();
  });

  it('até 500 lançamentos a mudança de categoria é uma gravação só', async () => {
    const items = Array.from({ length: 501 }, (_, i) => ({ id: `id-${i}`, oldCategory: 'Outros' }));
    await repo.batchUpdateTransactionsWithHistory('u1', items.slice(0, 500), { category: 'Lazer' });
    expect(calls.filter(c => c.op === 'rpc')).toHaveLength(1);
    results = [{ data: 500, error: null }, { data: null, error: { message: 'timeout' } }];
    const error = await repo.batchUpdateTransactionsWithHistory('u1', items, { category: 'Lazer' }).catch((e: unknown) => e);
    expect(savedIdsOf(error)).toHaveLength(500);
  });

  it('desfazer que para no meio diz o que já voltou; falha no primeiro bloco não tem parte gravada', async () => {
    const items = [{ id: 'a', oldCategory: 'Lazer' }, { id: 'b', oldCategory: 'Saúde' }];
    const active = { data: items.map(({ id }) => ({ id, category: 'Casa' })), error: null };
    results = [active, { data: 1, error: null }, { data: null, error: { message: 'timeout' } }];
    expect(savedIdsOf(await repo.batchUndoBulkUpdateTransactionsWithHistory('u1', items).catch((e: unknown) => e))).toEqual(['a']);
    results = [active, { data: null, error: { message: 'timeout' } }];
    const error = await repo.batchUndoBulkUpdateTransactionsWithHistory('u1', items).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(Error);
    expect(savedIdsOf(error)).toEqual([]);
  });

  it('o banco mudou menos do que foi pedido: devolve quem ficou de fora, sem contar como salvo', async () => {
    const items = ['a', 'b', 'c'].map(id => ({ id, oldCategory: 'Outros' }));
    results = [{ data: 2, error: null }, { data: [{ id: 'a', category: 'Lazer' }, { id: 'c', category: 'Lazer' }], error: null }];
    await expect(repo.batchUpdateTransactionsWithHistory('u1', items, { category: 'Lazer' })).resolves.toEqual(['b']);
  });

  it('499 de 500 e o bloco seguinte falha: só os 499 contam', async () => {
    const items = Array.from({ length: 501 }, (_, i) => ({ id: `id-${i}`, oldCategory: 'Outros' }));
    const active = items.slice(1, 500).map(({ id }) => ({ id, category: 'Lazer' }));
    results = [{ data: 499, error: null }, { data: active.slice(0, 199), error: null }, { data: active.slice(199, 399), error: null },
      { data: active.slice(399), error: null }, { data: null, error: { message: 'timeout' } }];
    const error = await repo.batchUpdateTransactionsWithHistory('u1', items, { category: 'Lazer' }).catch((e: unknown) => e);
    expect(savedIdsOf(error)).toEqual(active.map(row => row.id));
  });

  it('nenhuma linha mudou: lote, conciliação e edição avisam em vez de dar certo', async () => {
    const gone = { code: 'failed-precondition' };
    results = [{ data: 0, error: null }];
    await expect(repo.batchUpdateTransactionsWithHistory('u1', [{ id: 'a', oldCategory: 'Outros' }], { category: 'Lazer' })).rejects.toMatchObject(gone);
    results = [{ data: 0, error: null }];
    await expect(repo.updateTransactionWithHistory('u1', 'a', { category: 'Lazer' }, { origin: 'reconcile' })).rejects.toMatchObject(gone);
    results = [{ data: [], error: null }];
    await expect(repo.updateTransactionWithHistory('u1', 'a', { category: 'Lazer' })).rejects.toMatchObject(gone);
  });

  it('desfazer deixa como está o que mudou depois do lote ou foi excluído', async () => {
    const items = ['a', 'b', 'c'].map(id => ({ id, oldCategory: 'Casa', newCategory: 'Lazer' }));
    results = [{ data: [{ id: 'a', category: 'Lazer' }, { id: 'b', category: 'Saúde' }], error: null }];
    await expect(repo.batchUndoBulkUpdateTransactionsWithHistory('u1', items)).resolves.toEqual(['b', 'c']);
    expect(calls.filter(c => c.op === 'rpc').map(c => (c.args[1] as { p_ids: string[] }).p_ids)).toEqual([['a']]);
  });

  it('patch fora da RPC (exclusão lógica) cai no UPDATE direto mesmo com origem', async () => {
    await repo.updateTransactionWithHistory('u1', 't1', { isDeleted: false }, { origin: 'reconcile' });
    expect(calls.find(c => c.op === 'rpc')).toBeUndefined();
    expect(calls).toContainEqual({ op: 'update', args: [{ deleted_at: null }] });
  });

  it('importação ignora hashes já gravados e repetidos no arquivo', async () => {
    results = [
      { data: [{ import_hash: 'h1' }], error: null },   // já existe no banco
      { data: [{ id: 'n1' }], error: null },            // insere só h2
    ];
    const tx = (h: string) => ({ description: 'Compra', value_cents: 100 as never, type: 'saida' as const, category: 'Outros', date: '2026-11-01', source: 'csv' as const, importHash: h });
    const res = await repo.saveAllTransactions('u1', [tx('h1'), tx('h2'), tx('h2')]);
    expect(res).toEqual({ added: 1, duplicates: 2, invalid: 0 });
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted.map(r => r['import_hash'])).toEqual(['h2']);
    expect(inserted[0]).toMatchObject({ source: 'csv' });
  });

  it('reimportar o OFX na mesma conta não duplica mesmo com hash diferente', async () => {
    results = [
      { data: [], error: null },                                                          // hashes novos (metadados diferentes)
      { data: [{ account_id: 'acc-1', fit_id: 'F1', value_cents: '15232', type: 'saida', date: '2026-02-20' }], error: null },     // F1 já existe
      { data: [{ id: 'n1' }], error: null },                                              // insere só F2
    ];
    const ofx = (fitId: string, cents: number) => ({
      description: 'DA DEMAE', value_cents: cents as never, type: 'saida' as const, category: 'Outros',
      date: '2026-02-20', source: 'ofx' as const, fitId, accountId: 'acc-1',
    });
    const res = await repo.saveAllTransactions('u1', [ofx('F1', 15232), ofx('F2', 999)]);
    expect(res).toEqual({ added: 1, duplicates: 1, invalid: 0 });
    expect(calls).toContainEqual({ op: 'in', args: ['fit_id', ['F1', 'F2']] });
    // Excluídos não contam como repetidos: a tela já perguntou.
    expect(calls.filter(c => c.op === 'is' && c.args[0] === 'deleted_at')).toHaveLength(2);
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted.map(r => r['fit_id'])).toEqual(['F2']);
  });

  it('não perde um lançamento se FITID, valor e tipo forem iguais em outra conta', async () => {
    results = [
      { data: [], error: null },
      { data: [
        { account_id: 'acc-1', fit_id: 'F1', value_cents: '15232', type: 'saida' },
        { account_id: null, fit_id: 'F1', value_cents: '15232', type: 'saida' },
      ], error: null },
      { data: [{ id: 'n2' }, { id: 'n3' }], error: null },
    ];
    const tx = (accountId: string) => ({
      description: 'Compra', value_cents: 15232 as never, type: 'saida' as const, category: 'Outros',
      date: '2026-02-20', source: 'ofx' as const, fitId: 'F1', accountId,
    });
    expect(await repo.saveAllTransactions('u1', [tx('acc-2'), tx('acc-3')]))
      .toEqual({ added: 2, duplicates: 0, invalid: 0 });
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted.map(r => r['account_id'])).toEqual(['acc-2', 'acc-3']);
    expect(inserted[0]!['import_hash']).not.toBe(inserted[1]!['import_hash']);
  });

  it('fatura importada em outro cartão com o mesmo FITID não é duplicata; no mesmo cartão é', async () => {
    results = [
      { data: [], error: null },
      { data: [{ account_id: null, card_id: 'card-a', fit_id: 'F1', value_cents: '15232', type: 'saida', date: '2026-02-20' }], error: null },
      { data: [{ id: 'n1' }], error: null },
    ];
    const tx = (cardId: string) => ({
      description: 'Compra', value_cents: 15232 as never, type: 'saida' as const, category: 'Outros',
      date: '2026-02-20', source: 'ofx' as const, fitId: 'F1', cardId,
    });
    expect(await repo.saveAllTransactions('u1', [tx('card-a'), tx('card-b')]))
      .toEqual({ added: 1, duplicates: 1, invalid: 0 });
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted.map(r => r['card_id'])).toEqual(['card-b']);
  });

  it('mesmo FITID com outro valor não é tratado como duplicado', async () => {
    results = [
      { data: [], error: null },
      { data: [{ fit_id: 'F1', value_cents: '100', type: 'saida' }], error: null },
      { data: [{ id: 'n1' }], error: null },
    ];
    const res = await repo.saveAllTransactions('u1', [{
      description: 'Tarifa', value_cents: 200 as never, type: 'saida' as const, category: 'Outros',
      date: '2026-02-20', source: 'ofx' as const, fitId: 'F1',
    }]);
    expect(res).toEqual({ added: 1, duplicates: 0, invalid: 0 });
  });

  it('grava duas ocorrências confirmadas sem persistir o índice e impede a reimportação', async () => {
    results = [{ data: [], error: null }, { data: [{ id: 'n1' }, { id: 'n2' }], error: null }];
    const tx = { description: 'Padaria', value_cents: 1250 as never, type: 'saida' as const, category: 'Alimentação', date: '2026-11-03', source: 'csv' as const };
    const extra = { ...tx, _importOccurrence: 2 };
    await expect(repo.saveAllTransactions('u1', [tx, extra]))
      .resolves.toEqual({ added: 2, duplicates: 0, invalid: 0 });
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted[0]?.['import_hash']).not.toBe(inserted[1]?.['import_hash']);
    expect(inserted[1]).not.toHaveProperty('_importOccurrence');
    results = [{ data: inserted.map(r => ({ import_hash: r['import_hash'] })), error: null }];
    await expect(repo.saveAllTransactions('u1', [tx, extra]))
      .resolves.toEqual({ added: 0, duplicates: 2, invalid: 0 });
  });

  describe('D5 — importação atômica e conflito de FITID com outra data', () => {
    const ofx = (fitId: string, cents: number, over: Record<string, unknown> = {}) => ({
      description: 'Lançamento fictício', value_cents: cents as never, type: 'saida' as const, category: 'Outros',
      date: '2026-11-10', source: 'ofx' as const, fitId, accountId: 'acc-A', ...over,
    });
    const inserts = () => calls.filter(c => c.op === 'insert').map(c => (c.args[0] as unknown[]).length);

    it('mesmo FITID, conta, valor e tipo com outra data: conflito, não grava e não conta como duplicata', async () => {
      results = [
        { data: [], error: null },
        { data: [{ account_id: 'acc-A', fit_id: 'F7', value_cents: '10001', type: 'saida', date: '2026-11-12' }], error: null },
      ];
      const res = await repo.saveAllTransactions('u1', [ofx('F7', 10001)]);
      expect(res).toEqual({ added: 0, duplicates: 0, invalid: 0, conflicts: 1 });
      expect(inserts()).toEqual([]);
    });

    it('mesma data continua sendo duplicata', async () => {
      results = [
        { data: [], error: null },
        { data: [{ account_id: 'acc-A', fit_id: 'F7', value_cents: '10001', type: 'saida', date: '2026-11-10' }], error: null },
      ];
      expect(await repo.saveAllTransactions('u1', [ofx('F7', 10001)])).toEqual({ added: 0, duplicates: 1, invalid: 0 });
    });

    it('201 linhas: lê em blocos e grava num único INSERT', async () => {
      const rows = Array.from({ length: 201 }, (_, i) => ofx(`F${i}`, 100 + i));
      results = [
        { data: [], error: null }, { data: [], error: null },
        { data: [], error: null }, { data: [], error: null },
        { data: Array.from({ length: 201 }, (_, i) => ({ id: `n${i}` })), error: null },
      ];
      await expect(repo.saveAllTransactions('u1', rows)).resolves.toEqual({ added: 201, duplicates: 0, invalid: 0 });
      expect(inserts()).toEqual([201]);
    });

    it('falha na gravação não deixa nada gravado nem tenta linha a linha', async () => {
      const rows = Array.from({ length: 201 }, (_, i) => ofx(`F${i}`, 100 + i));
      results = [
        { data: [], error: null }, { data: [], error: null },
        { data: [], error: null }, { data: [], error: null },
        { data: null, error: { code: 'XX000', message: 'falha simulada' } },
      ];
      await expect(repo.saveAllTransactions('u1', rows)).rejects.toThrow('Nada foi gravado');
      expect(inserts()).toEqual([201]);
    });

    it('corrida com outra importação (23505): refaz a conferência e grava só o que faltou, ainda num INSERT', async () => {
      results = [
        { data: [], error: null }, { data: [], error: null },
        { data: null, error: { code: '23505' } },
        { data: [], error: null },
        { data: [{ account_id: 'acc-A', fit_id: 'F1', value_cents: '101', type: 'saida', date: '2026-11-10' }], error: null },
        { data: [{ id: 'n0' }], error: null },
      ];
      const res = await repo.saveAllTransactions('u1', [ofx('F0', 100), ofx('F1', 101)]);
      expect(res).toEqual({ added: 1, duplicates: 1, invalid: 0 });
      expect(inserts()).toEqual([2, 1]);
    });

    it('mesmo FITID e valor com sinal oposto (estorno) é outro lançamento', async () => {
      results = [
        { data: [], error: null },
        { data: [{ account_id: 'acc-A', fit_id: 'F9', value_cents: '10001', type: 'saida', date: '2026-11-10' }], error: null },
        { data: [{ id: 'n1' }], error: null },
      ];
      expect(await repo.saveAllTransactions('u1', [ofx('F9', 10001, { type: 'entrada' })])).toEqual({ added: 1, duplicates: 0, invalid: 0 });
    });

    it('a data civil do OFX é a gravada (sem deslocamento de fuso)', async () => {
      results = [{ data: [], error: null }, { data: [], error: null }, { data: [{ id: 'n1' }], error: null }];
      await repo.saveAllTransactions('u1', [ofx('F1', 10001, { date: '2026-12-31' })]);
      const row = (calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>)[0];
      expect(row).toMatchObject({ date: '2026-12-31', account_id: 'acc-A', fit_id: 'F1', value_cents: 10001 });
    });

    it(`acima de ${MAX_IMPORT_ROWS} linhas recusa antes de qualquer gravação`, async () => {
      const rows = Array.from({ length: MAX_IMPORT_ROWS + 1 }, (_, i) => ofx(`F${i}`, 100 + i));
      await expect(repo.saveAllTransactions('u1', rows)).rejects.toThrow('Divida em partes');
      expect(calls.filter(c => c.op === 'insert' || c.op === 'in')).toEqual([]);
    });
  });

  it('sem importHash calcula o mesmo hash estável do importador Firebase (reimportar não duplica)', async () => {
    results = [
      { data: [], error: null },              // nenhum hash gravado ainda
      { data: [{ id: 'n1' }], error: null },  // insere uma
    ];
    const tx = { description: 'Padaria', value_cents: 1250 as never, type: 'saida' as const, category: 'Alimentação', date: '2026-11-03', source: 'csv' as const };
    const res = await repo.saveAllTransactions('u1', [tx, { ...tx }]);
    expect(res).toEqual({ added: 1, duplicates: 1, invalid: 0 });
    const inserted = calls.find(c => c.op === 'insert')!.args[0] as Array<Record<string, unknown>>;
    expect(inserted).toHaveLength(1);
    expect(String(inserted[0]!['import_hash'])).toMatch(/^[0-9a-f]{64}$/);
    expect(inserted[0]).not.toHaveProperty('descriptionLower');
  });
});

describe('transactionGatewaySupabase', () => {
  const flush = () => new Promise(r => setTimeout(r, 0));

  it('janela padrão: mais recentes (id desempata), só ativas, primeira página', async () => {
    results = [{ data: [baseRow], error: null }];
    const pages: unknown[] = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    expect(pages).toEqual([{ docs: [mapTransactionRow(baseRow)], rawCount: 1, cursor: { q: {}, offset: 1, extent: { rows: 500 } }, coversLoaded: true, exhausted: true }]);
    expect(calls).toContainEqual({ op: 'is', args: ['deleted_at', null] });
    expect(calls).toContainEqual({ op: 'order', args: ['created_at', { ascending: false }] });
    expect(calls).toContainEqual({ op: 'order', args: ['id', { ascending: false }] });
    expect(calls.find(c => c.op === 'range')?.args[0]).toBe(0);
    stop();
    expect(client.removeChannel).toHaveBeenCalled();
  });

  it('busca por termo escapa curingas; categoria e intervalo filtram por data', async () => {
    gateway.subscribeWindow('u1', { term: '50%_off' }, () => {}, () => {})();
    await flush();
    expect(calls).toContainEqual({ op: 'ilike', args: ['description', '%50\\%\\_off%'] });
    calls.length = 0;
    gateway.subscribeWindow('u1', { category: 'Lazer' }, () => {}, () => {})();
    await flush();
    expect(calls).toContainEqual({ op: 'eq', args: ['category', 'Lazer'] });
    expect(calls).toContainEqual({ op: 'order', args: ['date', { ascending: false }] });
    calls.length = 0;
    gateway.subscribeWindow('u1', { dateFrom: '2026-11-01', dateTo: '2026-11-30' }, () => {}, () => {})();
    await flush();
    expect(calls).toContainEqual({ op: 'gte', args: ['date', '2026-11-01'] });
    expect(calls).toContainEqual({ op: 'lte', args: ['date', '2026-11-30'] });
  });

  it('recarrega em mudança do banco e quando o canal entra; ignora resposta após parar', async () => {
    const pages: unknown[] = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    const onChange = channel.on.mock.calls[channel.on.mock.calls.length - 1]?.[2] as () => void;
    const subCalls = channel.subscribe.mock.calls;
    const onStatus = subCalls[subCalls.length - 1]?.[0] as (s: string) => void;
    vi.useFakeTimers();
    onChange();
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    await flush();
    onStatus('SUBSCRIBED');
    await flush();
    expect(pages).toHaveLength(3);
    stop();
    vi.useFakeTimers();
    onChange();
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    await flush();
    expect(pages).toHaveLength(3);
  });

  it('gravação desta aba recarrega a lista mesmo sem evento em tempo real', async () => {
    const pages: unknown[] = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    vi.useFakeTimers();
    await repo.softDeleteTransactionWithHistory('u1', 't1');
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    expect(pages).toHaveLength(2);
    stop();
    await repo.softDeleteTransactionWithHistory('u1', 't1');
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    expect(pages).toHaveLength(2);
  });

  it('erro na janela vai para onError', async () => {
    results = [{ data: null, error: { code: '42501' } }];
    const onError = vi.fn();
    gateway.subscribeWindow('u1', {}, () => {}, onError);
    await flush();
    expect(onError).toHaveBeenCalledWith({ code: '42501' });
  });

  it('loadOlder repete o filtro da janela a partir da posição; sem cursor não consulta', async () => {
    results = [{ data: [baseRow], error: null }];
    const page = await gateway.loadOlder('u1', { q: { category: 'Lazer' }, offset: 500 });
    expect(page.rawCount).toBe(1);
    expect(page.cursor).toEqual({ q: { category: 'Lazer' }, offset: 501 });
    expect(calls).toContainEqual({ op: 'eq', args: ['category', 'Lazer'] });
    expect(calls.find(c => c.op === 'range')?.args[0]).toBe(500);
    calls.length = 0;
    expect(await gateway.loadOlder('u1', null)).toEqual({ docs: [], rawCount: 0, cursor: null });
    expect(calls).toHaveLength(0);
  });

  it('após carregar página antiga, a recarga em tempo real cobre janela + páginas (sem buraco na fronteira)', async () => {
    const fullPage = Array.from({ length: 500 }, (_, i) => ({ ...baseRow, id: `w${i}` }));
    results = [{ data: fullPage, error: null }];
    const pages: Array<{ rawCount: number; cursor: unknown }> = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    const cursor = pages[0]?.cursor;
    results = [{ data: [{ ...baseRow, id: 'old1' }, { ...baseRow, id: 'old2' }], error: null }];
    await gateway.loadOlder('u1', cursor);

    calls.length = 0;
    results = [
      { data: fullPage, error: null },
      { data: [{ ...baseRow, id: 'w499' }, { ...baseRow, id: 'old1' }, { ...baseRow, id: 'old2' }], error: null },
    ];
    const onChange = channel.on.mock.calls[channel.on.mock.calls.length - 1]?.[2] as () => void;
    vi.useFakeTimers();
    onChange();
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    await flush();
    expect(calls.filter(c => c.op === 'range').map(c => c.args)).toEqual([[0, 499], [500, 999]]);
    expect(pages[pages.length - 1]).toMatchObject({ rawCount: 503, coversLoaded: true, exhausted: true });
    stop();
  });

  it('inclui a página antiga carregada enquanto a recarga já estava em andamento', async () => {
    const firstPage = Array.from({ length: 500 }, (_, i) => ({ ...baseRow, id: `janela-${i}` }));
    const olderPage = Array.from({ length: 500 }, (_, i) => ({ ...baseRow, id: `antiga-${i}` }));
    results = [{ data: firstPage, error: null }];
    const onNext = vi.fn();
    const onError = vi.fn();
    const stop = gateway.subscribeWindow('u1', {}, onNext, onError);
    try {
      await flush();
      expect(onNext).toHaveBeenCalledTimes(1);
      const cursor = onNext.mock.calls[0]?.[0].cursor;
      const subCalls = channel.subscribe.mock.calls;
      const onStatus = subCalls[subCalls.length - 1]?.[0] as (s: string) => void;
      calls.length = 0;

      let finishRefresh!: (result: Result) => void;
      results = [
        new Promise<Result>(resolve => { finishRefresh = resolve; }),
        { data: olderPage, error: null },
        { data: olderPage, error: null },
      ];
      onStatus('SUBSCRIBED');
      await flush();
      expect(onNext).toHaveBeenCalledTimes(1);
      expect(calls.filter(c => c.op === 'range').map(c => c.args)).toEqual([[0, 499]]);

      const loaded = await gateway.loadOlder('u1', cursor);
      expect(loaded.rawCount).toBe(500);
      finishRefresh({ data: firstPage, error: null });
      await flush();

      expect(onNext).toHaveBeenCalledTimes(2);
      expect(onError).not.toHaveBeenCalled();
      const refreshed = onNext.mock.calls[1]?.[0];
      expect(refreshed).toMatchObject({
        rawCount: 1000, coversLoaded: true, exhausted: false, cursor: { offset: 1000 },
      });
      expect(refreshed.docs.map((tx: { id: string }) => tx.id)).toEqual(
        [...firstPage, ...olderPage].map(row => row.id),
      );
      expect(calls.filter(c => c.op === 'range').map(c => c.args)).toEqual(
        [[0, 499], [500, 999], [500, 999]],
      );
    } finally {
      stop();
    }
  });

  it('rajada de eventos em tempo real (importação) vira UMA recarga só', async () => {
    results = [{ data: [baseRow], error: null }];
    const pages: unknown[] = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    const onChange = channel.on.mock.calls[channel.on.mock.calls.length - 1]?.[2] as () => void;

    calls.length = 0;
    results = [{ data: [baseRow], error: null }];
    vi.useFakeTimers();
    for (let i = 0; i < 50; i++) onChange();
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS - 1);
    expect(calls.filter(c => c.op === 'range')).toHaveLength(0);
    await vi.advanceTimersByTimeAsync(1);
    vi.useRealTimers();
    await flush();
    expect(calls.filter(c => c.op === 'range')).toHaveLength(1);
    stop();
  });

  it('ao voltar a conexão, recarrega a janela; ao parar, deixa de ouvir', async () => {
    results = [{ data: [baseRow], error: null }];
    const pages: unknown[] = [];
    const stop = gateway.subscribeWindow('u1', {}, p => pages.push(p), () => {});
    await flush();
    expect(pages).toHaveLength(1);
    results = [{ data: [baseRow], error: null }];
    vi.useFakeTimers();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    await flush();
    expect(pages).toHaveLength(2);

    stop();
    vi.useFakeTimers();
    window.dispatchEvent(new Event('online'));
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS);
    vi.useRealTimers();
    await flush();
    expect(pages).toHaveLength(2);
  });

  it('fetchOne, create idempotente e newId uuid', async () => {
    results = [{ data: baseRow, error: null }];
    expect((await gateway.fetchOne('u1', 't1'))?.id).toBe('t1');
    results = [{ data: null, error: null }];
    expect(await gateway.fetchOne('u1', 'nope')).toBeNull();

    results = [{ data: { id: 'n1' }, error: null }];
    const key = gateway.newId('u1');
    expect(key).toMatch(/^[0-9a-f-]{36}$/);
    expect(await gateway.create('u1', {
      description: 'Café', value_cents: 850 as never, type: 'saida', category: 'Alimentação', date: '2026-11-12',
    }, key)).toBe('n1');
    const insert = calls.find(c => c.op === 'insert')!.args[0] as Record<string, unknown>;
    expect(insert).toMatchObject({ id: key, idempotency_key: key });
  });

  it('escapeLike', () => {
    expect(escapeLike('a%b_c\\d')).toBe('a\\%b\\_c\\\\d');
  });
});

describe('mapSupabaseErrorCode', () => {
  it('falhas permanentes viram categorias que a fila não repete; o resto fica sem código', () => {
    expect(mapSupabaseErrorCode({ code: '42501' })).toBe('permission-denied');
    expect(mapSupabaseErrorCode({ code: 'PGRST301' })).toBe('unauthenticated');
    expect(mapSupabaseErrorCode({ code: '23514' })).toBe('invalid-argument');
    expect(mapSupabaseErrorCode({ code: '22P02' })).toBe('invalid-argument');
    expect(mapSupabaseErrorCode({ code: 'PGRST204' })).toBe('invalid-argument');
    expect(mapSupabaseErrorCode({ code: '57014' })).toBeUndefined();
    expect(mapSupabaseErrorCode({ code: '53400' })).toBeUndefined();
    expect(mapSupabaseErrorCode(null)).toBeUndefined();
  });

  it('create com erro permanente mantém o código no erro lançado', async () => {
    results = [{ data: null, error: { code: '23514', message: 'check' } }];
    await expect(gateway.create('u1', {
      description: 'Mercado', value_cents: 100, type: 'saida', category: 'Lazer', date: '2026-11-10',
    } as never, 'idem-key-1234')).rejects.toMatchObject({ code: 'invalid-argument' });
  });
});

describe('listTransactionsInPeriodForDedupe', () => {
  const page = (n: number, offset: number) => Array.from({ length: n }, (_, i) => ({
    ...baseRow, id: `t${String(offset + i).padStart(5, '0')}`,
  }));

  it('confere até uma página vazia, mesmo se o servidor devolver uma página curta', async () => {
    results = [{ data: page(5, 0), error: null }, { data: page(3, 5), error: null }, { data: [], error: null }];
    const result = await listTransactionsInPeriodForDedupe('2024-12-04', '2026-11-23', 'a1');
    expect(result.status).toBe('complete');
    if (result.status === 'complete') expect(result.rows).toHaveLength(8);
    expect(calls.filter(c => c.op === 'eq')).toEqual(Array(3).fill({ op: 'eq', args: ['account_id', 'a1'] }));
    expect(calls).toContainEqual({ op: 'gte', args: ['date', '2024-12-04'] });
    expect(calls).toContainEqual({ op: 'lte', args: ['date', '2026-11-23'] });
    expect(calls.filter(c => c.op === 'gt').map(c => c.args)).toEqual([['id', 't00004'], ['id', 't00007']]);
    expect(calls).not.toContainEqual({ op: 'is', args: ['deleted_at', null] });
  });

  it('separa período inválido, consulta vazia e falha depois de uma página', async () => {
    expect(await listTransactionsInPeriodForDedupe('2026-12-01', '2026-11-01', null)).toEqual({ status: 'unavailable' });
    expect(calls).toHaveLength(0);
    results = [{ data: [], error: null }];
    expect(await listTransactionsInPeriodForDedupe('2026-11-01', '2026-11-30', null)).toEqual({ status: 'complete', rows: [] });
    results = [{ data: page(1, 0), error: null }, { data: null, error: { message: 'x' } }];
    expect(await listTransactionsInPeriodForDedupe('2026-11-01', '2026-11-30', null)).toEqual({ status: 'unavailable' });
    expect(calls).toContainEqual({ op: 'is', args: ['account_id', null] });
  });

  it('cancela a consulta após 15 segundos sem aceitar histórico parcial', async () => {
    vi.useFakeTimers();
    try {
      let signal: AbortSignal | undefined;
      const delayed: Record<string, unknown> = {};
      for (const op of ['select', 'gte', 'lte', 'is', 'order', 'limit']) delayed[op] = () => delayed;
      delayed['abortSignal'] = (value: AbortSignal) => {
        signal = value;
        return new Promise<Result>(resolve => {
          value.addEventListener('abort', () => resolve({ data: null, error: { code: 'timeout' } }), { once: true });
        });
      };
      client.from.mockImplementationOnce(() => delayed);
      const result = listTransactionsInPeriodForDedupe('2026-11-01', '2026-11-30', null);
      expect(signal?.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(15_000);
      expect(signal?.aborted).toBe(true);
      await expect(result).resolves.toEqual({ status: 'unavailable' });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([false, true])('comprova fim ou excedente no limite de 20 mil (%s)', async hasMore => {
    results = Array.from({ length: 20 }, (_, i) => ({ data: page(1000, i * 1000), error: null }));
    results.push({ data: page(hasMore ? 1 : 0, 20000), error: null });
    const result = await listTransactionsInPeriodForDedupe('2024-01-01', '2026-12-31', 'a1');
    if (hasMore) expect(result).toEqual({ status: 'too_many' });
    else {
      expect(result.status).toBe('complete');
      if (result.status === 'complete') expect(result.rows).toHaveLength(20_000);
    }
    expect(calls.filter(c => c.op === 'limit').slice(-1)[0]?.args).toEqual([1]);
  });
});
