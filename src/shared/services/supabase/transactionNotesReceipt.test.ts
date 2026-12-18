import { describe, expect, it } from 'vitest';
import { mapTransactionRow, toTransactionColumns, type TransactionRow } from './transactionRepoSupabase';
import { buildManualCreatePayload, normalizeUpdatePayload } from '../firestoreCore';
import { toCentavos } from '../../types/money';

const UID = '0f8fad5b-d9cb-469f-a165-70867728950e';

const row: TransactionRow = {
  id: 't1', description: 'Farmácia', value_cents: 4590, type: 'saida', category: 'Saúde',
  date: '2026-12-10', account_id: null, card_id: null, from_account_id: null, to_account_id: null,
  installment_group_id: null, installment_index: null, installment_count: null,
  installment_total_cents: null, is_recurring: false, tags: [], source: 'manual', fit_id: null,
  import_hash: null, competencia: null, paid_invoice_month: null, reconciliation_status: null,
  reconciled_at: null, deleted_at: null, created_at: '2026-12-10T12:00:00Z', updated_at: '2026-12-10T12:00:00Z',
};

describe('observação e comprovante', () => {
  it('lê do banco só quando existem', () => {
    expect(mapTransactionRow(row)).not.toHaveProperty('notes');
    expect(mapTransactionRow(row)).not.toHaveProperty('receiptPath');
    expect(mapTransactionRow({ ...row, notes: 'Remédio da Sarah', receipt_path: `${UID}/t1/a.jpg` }))
      .toMatchObject({ notes: 'Remédio da Sarah', receiptPath: `${UID}/t1/a.jpg` });
  });

  it('grava nas colunas e limpa com texto vazio', () => {
    expect(toTransactionColumns({ notes: 'Pago em dinheiro', receiptPath: `${UID}/t1/a.pdf` }))
      .toEqual({ notes: 'Pago em dinheiro', receipt_path: `${UID}/t1/a.pdf` });
    expect(toTransactionColumns({ notes: '', receiptPath: '' })).toEqual({ notes: null, receipt_path: null });
  });

  it('criação aceita observação e ignora observação em branco', () => {
    const base = { description: 'Farmácia', value_cents: toCentavos('45,90'), type: 'saida', category: 'Saúde', date: '2026-12-10' } as const;
    expect(buildManualCreatePayload({ ...base, notes: '  Remédio  ' })).toMatchObject({ notes: 'Remédio' });
    expect(buildManualCreatePayload({ ...base, notes: '   ' })).not.toHaveProperty('notes');
  });

  it('edição valida o tamanho e o caminho do comprovante', () => {
    expect(normalizeUpdatePayload({ notes: '' })).toEqual({ notes: '' });
    expect(() => normalizeUpdatePayload({ notes: 'x'.repeat(501) })).toThrow(/Atualização inválida/);
    expect(normalizeUpdatePayload({ receiptPath: `${UID}/t1/foto.webp` })).toEqual({ receiptPath: `${UID}/t1/foto.webp` });
    expect(normalizeUpdatePayload({ receiptPath: '' })).toEqual({ receiptPath: '' });
    expect(() => normalizeUpdatePayload({ receiptPath: `${UID}/../outro/a.jpg` })).toThrow();
    expect(() => normalizeUpdatePayload({ receiptPath: 'https://exemplo.com/a.jpg' })).toThrow();
  });
});
