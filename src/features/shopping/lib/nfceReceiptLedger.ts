import { DATA_BACKEND } from '../../../shared/config/backend';
import { getSupabase } from '../../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import type { NfceParseResult } from './nfceParser';
import { isValidChaveAcesso } from './nfceParser';
import { nfceCivilDate } from './nfceDate';

export const NFCE_LEDGER_ENABLED = DATA_BACKEND === 'supabase' && import.meta.env.VITE_ENABLE_NFCE_LEDGER === 'true';
export type NfceImportSource = 'xml' | 'html' | 'pdf';
export interface ReceiptSelection {
  index: number;
  quantity: string;
  unit: string;
  unitPriceCents: number;
}

interface ReceiptHeader {
  chave_acesso: string;
  emitente: string;
  emitente_cnpj: string;
  emitido_em: string | null;
  source: NfceImportSource;
  total_cents: number;
  soma_itens_cents: number;
  valor_bruto_cents: number | null;
  desconto_cents: number | null;
  aproximado_cents: number | null;
  ibs_cents: number | null;
  cbs_cents: number | null;
}

interface ReceiptFiscalItem {
  description: string;
  code: string;
  ean: string | null;
  unit: string;
  quantity: string;
  unit_price: string;
  total_cents: number;
  discount_cents: number | null;
}

export interface ReceiptPayload {
  p_header: ReceiptHeader;
  p_items: ReceiptFiscalItem[];
  p_selected: { line_no: number; quantity: string; unit: string; price_cents: number }[];
}

export interface ReceiptResult {
  status: 'imported' | 'already_imported' | 'conflict' | 'legacy_review';
  added: number;
  skipped: number;
}

const validCents = (value: number | null): boolean => value === null || (Number.isSafeInteger(value) && value >= 0);
const UNITS = new Set(['un','kg','g','L','mL','cx','pct','dz']);

/** Projeta uma nota fiscal sem CPF, QR, HTML/XML bruto ou identidade inferida.
 * Mantém a descrição/quantidade/preço fiscais originais separados da seleção
 * editada pelo usuário. Índices documentais não mudam se itens são desmarcados. */
export function buildReceiptPayload(parsed: NfceParseResult, source: NfceImportSource, selected: readonly ReceiptSelection[]): ReceiptPayload {
  if (!isValidChaveAcesso(parsed.chaveAcesso) || parsed.chaveAcesso.slice(20,22) !== '65' ||
      parsed.emitenteCnpj !== parsed.chaveAcesso.slice(6,20) ||
      parsed.itens.length < 1 || parsed.itens.length > 500 || selected.length < 1 || selected.length > 240) {
    throw new Error('Identidade ou quantidade fiscal inválida.');
  }
  const issue = nfceCivilDate(parsed.emitidoEm);
  if (issue && issue.slice(2,4) + issue.slice(5,7) !== parsed.chaveAcesso.slice(2,6)) {
    throw new Error('Data fiscal não corresponde à chave.');
  }
  const header: ReceiptHeader = {
    chave_acesso: parsed.chaveAcesso, emitente: parsed.emitenteNome, emitente_cnpj: parsed.emitenteCnpj,
    emitido_em: issue, source, total_cents: parsed.totalNotaCents, soma_itens_cents: parsed.somaItensCents,
    valor_bruto_cents: parsed.resumoHtml?.valorBrutoCents ?? null, desconto_cents: parsed.resumoHtml?.descontoCents ?? null,
    aproximado_cents: parsed.tributos.aproximadoCents, ibs_cents: parsed.tributos.ibsCents, cbs_cents: parsed.tributos.cbsCents,
  };
  if (![header.total_cents, header.soma_itens_cents, header.valor_bruto_cents, header.desconto_cents,
    header.aproximado_cents, header.ibs_cents, header.cbs_cents].every(validCents)) throw new Error('Valor fiscal inválido.');
  const items = parsed.itens.map(item => ({
    description: item.descricaoFiscal, code: item.codigo, ean: item.ean, unit: item.unidade,
    quantity: item.quantidadeStr, unit_price: item.valorUnitarioStr, total_cents: item.totalCents,
    // A consulta resumida/PDF não individualiza necessariamente descontos.
    discount_cents: source === 'xml' ? item.descontoCents : null,
  }));
  if (!items.every(item => validCents(item.total_cents) && validCents(item.discount_cents)) ||
      items.reduce((sum, item) => sum + BigInt(item.total_cents), 0n) !== BigInt(header.soma_itens_cents)) {
    throw new Error('Soma dos itens inválida.');
  }
  const indexes = new Set<number>();
  const selection = selected.map(item => {
    if (!Number.isInteger(item.index) || item.index < 0 || item.index >= items.length || indexes.has(item.index) ||
        !validCents(item.unitPriceCents) || item.unitPriceCents <= 0 || !UNITS.has(item.unit) ||
        !/^\d{1,6}([.,]\d{1,10})?$/.test(item.quantity) || !/[1-9]/.test(item.quantity)) {
      throw new Error('Revise os preços, unidades e quantidades selecionados.');
    }
    indexes.add(item.index);
    return { line_no: item.index + 1, quantity: item.quantity, unit: item.unit, price_cents: item.unitPriceCents };
  });
  return { p_header: header, p_items: items, p_selected: selection };
}

export function readReceiptResult(value: unknown): ReceiptResult {
  if (!value || typeof value !== 'object') throw new Error('Resultado da gravação não confirmado.');
  const row = value as Record<string, unknown>;
  const status = row.status;
  if ((status !== 'imported' && status !== 'already_imported' && status !== 'conflict' && status !== 'legacy_review') ||
      typeof row.added !== 'number' || !Number.isSafeInteger(row.added) || row.added < 0 ||
      typeof row.skipped !== 'number' || !Number.isSafeInteger(row.skipped) || row.skipped < 0) {
    throw new Error('Resultado da gravação não confirmado.');
  }
  return { status, added: row.added, skipped: row.skipped };
}

export async function recordReceipt(payload: ReceiptPayload): Promise<ReceiptResult> {
  if (!NFCE_LEDGER_ENABLED) throw new Error('Ledger fiscal indisponível neste ambiente.');
  const { data, error } = await getSupabase().rpc('record_nfce_receipt', payload);
  if (error) {
    logSanitizedFirebaseError('nfce_ledger_save', error);
    throw new Error('Não foi possível verificar a gravação fiscal.');
  }
  return readReceiptResult(data);
}
