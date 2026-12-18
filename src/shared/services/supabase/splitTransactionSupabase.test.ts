import { describe, it, expect, vi, beforeEach } from 'vitest';

type Result = { data: unknown; error: unknown };
let result: Result = { data: null, error: null };
const rpc = vi.fn((_fn: string, _args: unknown) => Promise.resolve(result));

vi.mock('../../api/supabase/client', () => ({ getSupabase: () => ({ rpc }) }));
vi.mock('../../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { mapTransactionRow, splitTransactionSupabase, type TransactionRow } from './transactionRepoSupabase';
import { buildImportDedupeFingerprint } from '../../../features/transactions/import/importConstants';

const row: TransactionRow = {
  id: 't1', description: 'MERCADO CENTRAL', value_cents: '25000', type: 'saida', category: 'Alimentação',
  date: '2026-12-01', account_id: 'a1', card_id: null, from_account_id: null, to_account_id: null,
  installment_group_id: null, installment_index: null, installment_count: null, installment_total_cents: null,
  is_recurring: false, tags: [], source: 'csv', fit_id: null, import_hash: 'h1', competencia: null,
  paid_invoice_month: null, reconciliation_status: null, reconciled_at: null,
  split_group_id: 'g1', split_total_cents: '30000',
  deleted_at: null, created_at: '2026-12-01T12:00:00Z', updated_at: '2026-12-01T12:00:00Z',
};

describe('dividir lançamento (Supabase)', () => {
  beforeEach(() => {
    rpc.mockClear();
    result = { data: null, error: null };
  });

  it('lê o grupo da divisão e o valor de antes da divisão', () => {
    const tx = mapTransactionRow(row);
    expect(tx.splitGroupId).toBe('g1');
    expect(tx.splitTotalCents).toBe(30000);
    expect(tx.value_cents).toBe(25000);
    const plain = mapTransactionRow({ ...row, split_group_id: null, split_total_cents: null });
    expect(plain.splitGroupId).toBeUndefined();
    expect(plain.splitTotalCents).toBeUndefined();
  });

  it('a importação reconhece o lançamento dividido pelo valor do extrato', () => {
    const original = mapTransactionRow(row);
    const fromStatement = { ...mapTransactionRow({ ...row, split_group_id: null, split_total_cents: null }), value_cents: 30000 as never, value: 300 };
    expect(buildImportDedupeFingerprint(original)).toBe(buildImportDedupeFingerprint(fromStatement));
  });

  it('chama a função do banco com centavos inteiros e categorias sem espaços nas pontas', async () => {
    result = { data: ['t1', 't2'], error: null };
    const ids = await splitTransactionSupabase('t1', [
      { category: ' Alimentação ', valueCents: 25000 },
      { category: 'Cuidados Pessoais', valueCents: 5000 },
    ]);
    expect(ids).toEqual(['t1', 't2']);
    expect(rpc).toHaveBeenCalledWith('split_transaction', {
      p_id: 't1',
      p_parts: [
        { category: 'Alimentação', value_cents: 25000 },
        { category: 'Cuidados Pessoais', value_cents: 5000 },
      ],
    });
  });

  it('erro do banco vira mensagem em português', async () => {
    result = { data: null, error: { code: '22023', message: 'a soma das partes (1) precisa ser igual ao valor do lançamento (2)' } };
    await expect(splitTransactionSupabase('t1', [
      { category: 'A', valueCents: 1 }, { category: 'B', valueCents: 0 },
    ])).rejects.toThrow('Não foi possível dividir o lançamento.');
  });
});
