import { useSupabaseTable } from '../../../hooks/supabase/useSupabaseTable';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';
import type { Centavos } from '../../../shared/types/money';
import { NFCE_LEDGER_ENABLED } from '../lib/nfceReceiptLedger';

interface ReceiptRow {
  id: string;
  emitente: string;
  emitido_em: string | null;
  total_cents: number | string;
  soma_itens_cents: number | string;
  desconto_declarado_cents: number | string | null;
  quantidade_itens: number;
}
export interface ReceiptSummary {
  id: string;
  issuer: string;
  issuedOn: string | null;
  totalCents: Centavos;
  itemSumCents: Centavos;
  declaredDiscountCents: Centavos | null;
  itemCount: number;
}
function mapReceipt(row: ReceiptRow): ReceiptSummary {
  return { id: row.id, issuer: row.emitente, issuedOn: row.emitido_em,
    totalCents: centsFromBigint(row.total_cents), itemSumCents: centsFromBigint(row.soma_itens_cents),
    declaredDiscountCents: row.desconto_declarado_cents === null ? null : centsFromBigint(row.desconto_declarado_cents),
    itemCount: row.quantidade_itens };
}
const OPTIONS = {
  table: 'nfce_receipt_ledger',
  columns: 'id,emitente,emitido_em,total_cents,soma_itens_cents,desconto_declarado_cents,quantidade_itens',
  orderBy: 'created_at', ascending: false, limit: 100,
  map: mapReceipt, loadOp: 'nfce_ledger_load',
} as const;

export function useReceiptLedgerHistory(uid: string) {
  return useSupabaseTable<ReceiptRow, ReceiptSummary>(NFCE_LEDGER_ENABLED ? uid : '', OPTIONS);
}
