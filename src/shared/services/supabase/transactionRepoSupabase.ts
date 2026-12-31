/**
 * transactionRepoSupabase.ts — mesmas operações do transactionRepo (Firebase),
 * sobre a tabela public.transactions do Supabase.
 *
 * - Histórico: gravado por trigger no banco (transaction_history), na mesma
 *   transação SQL da escrita. Por isso não há batch de history aqui.
 * - user_id vem de auth.uid() no banco; o cliente nunca envia.
 * - Validação: reaproveita os builders Zod do Firebase (buildManualCreatePayload /
 *   normalizeUpdatePayload) e só depois traduz para colunas.
 * - Exclusão é sempre lógica (deleted_at).
 */
import { getSupabase } from '../../api/supabase/client';
import { PartialBatchError } from '../../lib/partialBatch';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import { fromCentavos } from '../../types/money';
import type { CardChannel, ImportResult, Transaction } from '../../types/transaction';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';
import {
  buildManualCreatePayload,
  normalizeUpdatePayload,
  type ManualTransactionCreateDTO,
  type TransactionUpdateDTO,
} from '../firestoreCore';
import { PAGE_SIZE } from '../../../utils/transactionPagination';
import type { TransactionGateway, WindowPage, WindowQuery } from '../../../hooks/transactionGateway';
import {
  generateTransactionImportHash,
  normalizeImportTransaction,
  transactionToLedgerInput,
} from '../LedgerService';

export interface TransactionRow {
  id: string;
  description: string | null;
  value_cents: number | string | null;
  type: string | null;
  category: string | null;
  date: string | null;
  account_id: string | null;
  card_id: string | null;
  from_account_id: string | null;
  to_account_id: string | null;
  installment_group_id: string | null;
  installment_index: number | null;
  installment_count: number | null;
  installment_total_cents: number | string | null;
  is_recurring: boolean | null;
  tags: string[] | null;
  source: string | null;
  fit_id: string | null;
  import_hash: string | null;
  competencia: string | null;
  paid_invoice_month: string | null;
  reconciliation_status: string | null;
  reconciled_at: string | null;
  split_group_id?: string | null;
  split_total_cents?: number | string | null;
  deleted_at: string | null;
  created_at: string | null;
  updated_at: string | null;
  notes?: string | null;
  receipt_path?: string | null;
  card_final?: string | null;
  card_holder?: string | null;
  card_channel?: string | null;
}

export const TRANSACTION_COLUMNS = [
  'id', 'description', 'value_cents', 'type', 'category', 'date', 'account_id', 'card_id',
  'from_account_id', 'to_account_id', 'installment_group_id', 'installment_index',
  'installment_count', 'installment_total_cents', 'is_recurring', 'tags', 'source', 'fit_id',
  'import_hash', 'competencia', 'paid_invoice_month', 'reconciliation_status', 'reconciled_at',
  'split_group_id', 'split_total_cents', 'deleted_at', 'created_at', 'updated_at',
  'notes', 'receipt_path', 'card_final', 'card_holder', 'card_channel',
].join(', ');

const CHANNELS: ReadonlySet<string> = new Set<CardChannel>(['carteira_digital', 'virtual', 'cartao_senha']);
const SOURCES = new Set(['csv', 'ofx', 'pdf', 'manual']);

function millis(iso: string | null): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}

/** Linha do banco → Transaction do app (camelCase, centavos inteiros). */
export function mapTransactionRow(row: TransactionRow): Transaction {
  const cents = centsFromBigint(row.value_cents);
  const tx: Transaction = {
    id: row.id,
    description: row.description ?? '',
    value_cents: cents,
    value: fromCentavos(cents),
    schemaVersion: 2,
    type: row.type === 'entrada' || row.type === 'transferencia' ? row.type : 'saida',
    category: row.category ?? 'Outros',
    date: row.date ?? '',
    isRecurring: row.is_recurring === true,
    tags: row.tags ?? [],
    source: SOURCES.has(row.source ?? '') ? (row.source as NonNullable<Transaction['source']>) : 'manual',
    createdAt: millis(row.created_at),
    updatedAt: millis(row.updated_at),
  };
  if (row.account_id) tx.accountId = row.account_id;
  if (row.card_id) tx.cardId = row.card_id;
  if (row.card_final) tx.cardFinal = row.card_final;
  if (row.card_holder) tx.cardHolder = row.card_holder;
  if (row.card_channel && CHANNELS.has(row.card_channel)) tx.cardChannel = row.card_channel as CardChannel;
  if (row.from_account_id) tx.fromAccountId = row.from_account_id;
  if (row.to_account_id) tx.toAccountId = row.to_account_id;
  if (row.installment_group_id) tx.installmentGroupId = row.installment_group_id;
  if (row.installment_index !== null) tx.installmentIndex = row.installment_index;
  if (row.installment_count !== null) tx.installmentCount = row.installment_count;
  if (row.installment_total_cents !== null) {
    tx.installmentTotalCents = centsFromBigint(row.installment_total_cents);
  }
  if (row.fit_id) tx.fitId = row.fit_id;
  if (row.import_hash) tx.importHash = row.import_hash;
  if (row.competencia) tx.competencia = row.competencia;
  if (row.paid_invoice_month) tx.paidInvoiceMonth = row.paid_invoice_month;
  if (row.reconciliation_status === 'reconciled') tx.reconciliationStatus = 'reconciled';
  if (row.reconciled_at) tx.reconciledAt = millis(row.reconciled_at);
  if (row.split_group_id) tx.splitGroupId = row.split_group_id;
  if (row.split_total_cents !== null && row.split_total_cents !== undefined) {
    tx.splitTotalCents = centsFromBigint(row.split_total_cents);
  }
  if (row.notes) tx.notes = row.notes;
  if (row.receipt_path) tx.receiptPath = row.receipt_path;
  if (row.deleted_at) {
    tx.isDeleted = true;
    tx.deletedAt = millis(row.deleted_at);
  }
  return tx;
}

export const TRANSACTION_FIELD_TO_COLUMN: Record<string, string> = {
  description: 'description',
  value_cents: 'value_cents',
  type: 'type',
  category: 'category',
  date: 'date',
  accountId: 'account_id',
  cardId: 'card_id',
  cardFinal: 'card_final',
  cardHolder: 'card_holder',
  cardChannel: 'card_channel',
  fromAccountId: 'from_account_id',
  toAccountId: 'to_account_id',
  installmentGroupId: 'installment_group_id',
  installmentIndex: 'installment_index',
  installmentCount: 'installment_count',
  installmentTotalCents: 'installment_total_cents',
  isRecurring: 'is_recurring',
  tags: 'tags',
  source: 'source',
  fitId: 'fit_id',
  importHash: 'import_hash',
  competencia: 'competencia',
  paidInvoiceMonth: 'paid_invoice_month',
  reconciliationStatus: 'reconciliation_status',
  notes: 'notes',
  receiptPath: 'receipt_path',
};

/** Referências vazias viram NULL (FKs uuid no banco). */
// Texto vazio vira null: tirar a observação ou o comprovante limpa a coluna.
const NULLABLE_REFS = new Set(['account_id', 'card_id', 'from_account_id', 'to_account_id', 'notes', 'receipt_path']);

function toIsoOrNow(value: unknown): string {
  if (typeof value === 'number' && Number.isFinite(value)) return new Date(value).toISOString();
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return new Date().toISOString();
}

/**
 * Payload canônico do app (já validado por Zod) → colunas do banco.
 * Campos só do Firestore (descriptionLower, schemaVersion, account, uid…) são descartados.
 */
export function toTransactionColumns(payload: Record<string, unknown>): Record<string, unknown> {
  const cols: Record<string, unknown> = {};
  for (const [field, value] of Object.entries(payload)) {
    const column = TRANSACTION_FIELD_TO_COLUMN[field];
    if (!column || value === undefined) continue;
    cols[column] = NULLABLE_REFS.has(column) && !value ? null : value;
  }
  if (payload['isDeleted'] === true) cols['deleted_at'] = toIsoOrNow(payload['deletedAt']);
  else if (payload['isDeleted'] === false) cols['deleted_at'] = null;
  if (payload['reconciledAt'] !== undefined) {
    cols['reconciled_at'] = payload['reconciledAt'] === null ? null : toIsoOrNow(payload['reconciledAt']);
  }
  return cols;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const UNIQUE_VIOLATION = '23505';

/**
 * Traduz o código do Postgres/PostgREST para as categorias que a fila de
 * sincronização já entende: falhas permanentes não são repetidas.
 * Sem código (rede, 5xx, timeout, limite) → undefined → a fila tenta de novo.
 */
export function mapSupabaseErrorCode(error: unknown): string | undefined {
  const code = (error as { code?: unknown } | null)?.code;
  if (typeof code !== 'string') return undefined;
  if (code === '42501') return 'permission-denied';
  if (code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303') return 'unauthenticated';
  // 22xxx dado inválido, 23xxx constraint (check, not null, fk, unique), coluna/schema inexistente
  if (/^2[23]/.test(code) || code === '42703' || code === 'PGRST204') return 'invalid-argument';
  return undefined;
}

type ErrorOperation = Parameters<typeof logSanitizedFirebaseError>[0];

function fail(op: ErrorOperation, error: unknown, message: string, savedIds: readonly string[] = []): never {
  logSanitizedFirebaseError(op, error);
  const code = mapSupabaseErrorCode(error);
  const failure = savedIds.length > 0 ? new PartialBatchError(message, savedIds) : new Error(message);
  throw code ? Object.assign(failure, { code }) : failure;
}

type BulkSnapshotItem = {
  id: string;
  oldCategory: string;
  newCategory?: string;
  before?: Record<string, unknown>;
};

/** Ids por bloco quando eles vão no endereço da requisição. */
const CHUNK = 200;
/** Limite de `update_transactions_with_origin`: até aqui a mudança é uma só, tudo ou nada. */
const RPC_CHUNK = 500;

type WriteOrigin = 'manual' | 'ai' | 'reconcile' | 'bulk' | 'bulk_undo';

/** Colunas que a RPC update_transactions_with_origin aceita no patch. */
const RPC_PATCH_COLUMNS = new Set([
  'description', 'value_cents', 'type', 'category', 'date', 'account_id', 'card_id', 'is_recurring',
  'tags', 'source', 'fit_id', 'competencia', 'paid_invoice_month', 'reconciliation_status', 'reconciled_at',
  'card_final', 'card_holder', 'card_channel',
]);

/** Categoria de hoje de cada lançamento que ainda existe; o excluído fica fora do mapa. */
async function activeCategories(ids: readonly string[]): Promise<Map<string, string>> {
  const found = new Map<string, string>();
  for (const block of blocksOf(ids, CHUNK)) {
    const { data, error } = await getSupabase().from('transactions').select('id, category')
      .in('id', block).is('deleted_at', null);
    if (error) throw error;
    for (const row of (data ?? []) as { id: string; category: string }[]) found.set(row.id, row.category);
  }
  return found;
}

/**
 * Atualiza linhas gravando a origem certa no histórico (RPC da migração 0009) e devolve
 * os ids que o banco mudou: um lançamento excluído em outro aparelho não dá erro, só não muda.
 * Origem 'manual' ou patch com coluna fora da RPC: UPDATE direto (histórico 'manual').
 */
async function updateWithOrigin(
  ids: string[],
  cols: Record<string, unknown>,
  origin: WriteOrigin,
): Promise<{ error: unknown; changed: string[] }> {
  const viaRpc = origin !== 'manual' && Object.keys(cols).every(c => RPC_PATCH_COLUMNS.has(c));
  if (viaRpc) {
    const { data, error } = await getSupabase().rpc('update_transactions_with_origin', {
      p_ids: ids, p_patch: cols, p_origin: origin,
    });
    if (error) return { error, changed: [] };
    if (data === ids.length) return { error: null, changed: ids };
    if (data === 0) return { error: null, changed: [] };
    // A função devolve só a quantidade: os que faltam são os que não existem mais.
    try {
      const active = await activeCategories(ids);
      return { error: null, changed: ids.filter(id => active.has(id)) };
    } catch (readError) {
      return { error: readError, changed: [] };
    }
  }
  const { data, error } = await getSupabase().from('transactions').update(cols).in('id', ids).select('id');
  return { error, changed: ((data ?? []) as { id: string }[]).map(row => row.id) };
}

/** Linhas por bloco ao ler o histórico completo (= max-rows padrão do Supabase). */
export const FULL_HISTORY_BLOCK = 1000;

const DEDUPE_PAGE = 1000;
const DEDUPE_MAX_ROWS = 20000;
const DEDUPE_TIMEOUT_MS = 15_000;

export type ImportHistoryResult =
  | { status: 'complete'; rows: Transaction[] }
  | { status: 'unavailable' | 'too_many' };

export async function listTransactionsInPeriodForDedupe(
  periodStart: string,
  periodEnd: string,
  accountId: string | null,
  /** Fatura importada no cartão: compara com o que já está nele. */
  cardId?: string,
): Promise<ImportHistoryResult> {
  if (!periodStart || !periodEnd || periodStart > periodEnd) return { status: 'unavailable' };
  const all: Transaction[] = [];
  let lastId: string | undefined;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DEDUPE_TIMEOUT_MS);
  try {
    while (all.length <= DEDUPE_MAX_ROWS) {
      const query = getSupabase().from('transactions').select(TRANSACTION_COLUMNS)
        .gte('date', periodStart).lte('date', periodEnd);
      const scoped = cardId ? query.eq('card_id', cardId)
        : accountId === null ? query.is('account_id', null) : query.eq('account_id', accountId);
      const afterCursor = lastId === undefined ? scoped : scoped.gt('id', lastId);
      const { data, error } = await afterCursor.order('id', { ascending: true })
        .limit(Math.min(DEDUPE_PAGE, DEDUPE_MAX_ROWS + 1 - all.length))
        .abortSignal(controller.signal);
      if (error || controller.signal.aborted || !Array.isArray(data)) {
        throw error ?? new Error('import_history_unavailable');
      }
      const rows = data as unknown as TransactionRow[];
      // Uma página curta pode ser apenas o limite configurado no servidor.
      if (rows.length === 0) return { status: 'complete', rows: all };
      if (rows.length + all.length > DEDUPE_MAX_ROWS) return { status: 'too_many' };
      const cursor = rows[rows.length - 1]?.id;
      if (!cursor || cursor === lastId) throw new Error('import_history_cursor_invalid');
      all.push(...rows.map(mapTransactionRow));
      lastId = cursor;
    }
    return { status: 'too_many' };
  } catch (error) {
    logSanitizedFirebaseError('import_candidate_search', error);
    return { status: 'unavailable' };
  } finally {
    clearTimeout(timeout);
  }
}

/** Chave de um lançamento de extrato pelo FITID do banco, com valor e tipo. */
/** Teto de linhas por importação: um único INSERT atômico. */
export const MAX_IMPORT_ROWS = 5000;

function fitKey(accountId: string | null, fitId: string | null, valueCents: number | string, type: string): string {
  return JSON.stringify([accountId, fitId, String(valueCents), type]);
}

/** Onde o FITID vale: a conta; sem conta, o cartão da fatura importada nele. */
function fitScope(accountId: unknown, cardId: unknown): string | null {
  if (typeof accountId === 'string' && accountId) return accountId;
  return typeof cardId === 'string' && cardId ? `card:${cardId}` : null;
}

/**
 * Gravações desta aba avisam as listas abertas. O tempo real continua valendo
 * para outras abas e aparelhos, mas sozinho não basta: com o canal fora do ar,
 * a pessoa importava um extrato e a lista não mudava até recarregar a página.
 */
const localWriteListeners = new Set<() => void>();
function notifyLocalWrite(): void {
  localWriteListeners.forEach(listener => listener());
}

function blocksOf(ids: readonly string[], size: number): string[][] {
  const blocks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) blocks.push(ids.slice(i, i + size));
  return blocks;
}

/**
 * Grava bloco a bloco e devolve os ids que o banco confirmou. Se um bloco falha, o erro
 * leva esses ids, e a lista recarrega: até numa queda de rede o bloco pode ter entrado.
 * `write` que não informa `changed` confirma o bloco inteiro.
 */
async function writeInBlocks(
  op: ErrorOperation,
  message: string,
  blocks: readonly string[][],
  write: (ids: string[]) => PromiseLike<{ error: unknown; changed?: string[] }>,
): Promise<string[]> {
  const saved: string[] = [];
  for (const ids of blocks) {
    const { error, changed } = await write(ids);
    if (error) {
      notifyLocalWrite();
      fail(op, error, message, saved);
    }
    saved.push(...(changed ?? ids));
  }
  notifyLocalWrite();
  return saved;
}

/** Nada mudou no banco porque o lançamento não existe mais: repetir não resolve. */
function failGone(message: string): never {
  throw Object.assign(new Error(message), { code: 'failed-precondition' });
}

const leftOutOf = (ids: readonly string[], saved: readonly string[]): string[] => {
  const done = new Set(saved);
  return ids.filter(id => !done.has(id));
};

/** Só a origem é aproveitada; o gatilho do banco grava o antes e o depois. */
interface WriteHistoryInput {
  origin?: 'manual' | 'ai' | 'reconcile';
  [detail: string]: unknown;
}

export const transactionRepoSupabase = {
  /**
   * Histórico COMPLETO das transações ativas (IR, relatórios). O PostgREST
   * corta cada resposta no limite de linhas do projeto (1000 no Supabase), então
   * lê em blocos com ordem estável (id desempata) até um bloco vir incompleto.
   */
  async getTransactions(uid: string): Promise<Transaction[]> {
    if (!uid) return [];
    const rows: TransactionRow[] = [];
    for (let from = 0; ; from += FULL_HISTORY_BLOCK) {
      const { data, error } = await getSupabase()
        .from('transactions')
        .select(TRANSACTION_COLUMNS)
        .is('deleted_at', null)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .range(from, from + FULL_HISTORY_BLOCK - 1);
      if (error) fail('firestore_query', error, 'Não foi possível carregar as transações.');
      const chunk = (data ?? []) as unknown as TransactionRow[];
      rows.push(...chunk);
      if (chunk.length < FULL_HISTORY_BLOCK) break;
    }
    return rows.map(mapTransactionRow);
  },

  /**
   * Cria a transação. `txId` (id gerado no cliente, usado pela fila offline)
   * vira o id da linha quando é um uuid, e sempre a chave de idempotência:
   * reenviar a mesma criação devolve a linha já gravada em vez de duplicar.
   */
  async createManualTransactionWithHistory(
    uid: string,
    data: ManualTransactionCreateDTO,
    txId?: string,
  ): Promise<string> {
    if (!uid) throw new Error('Usuário não autenticado.');
    const cols = toTransactionColumns(buildManualCreatePayload(data));
    if (txId !== undefined) {
      if (txId.length < 8 || txId.length > 128) throw new Error('Identificador de transação inválido.');
      cols['idempotency_key'] = txId;
      if (UUID_RE.test(txId)) cols['id'] = txId;
    }
    const { data: row, error } = await getSupabase()
      .from('transactions')
      .insert(cols)
      .select('id')
      .single();
    if (!error && row) { notifyLocalWrite(); return (row as { id: string }).id; }

    if (txId !== undefined && (error as { code?: string } | null)?.code === UNIQUE_VIOLATION) {
      const { data: existing } = await getSupabase()
        .from('transactions')
        .select('id')
        .eq('idempotency_key', txId)
        .maybeSingle();
      if (existing) return (existing as { id: string }).id;
    }
    return fail('transaction_add', error, 'Não foi possível salvar a transação.');
  },

  async updateTransactionWithHistory(
    uid: string,
    id: string,
    data: TransactionUpdateDTO,
    historyEvent?: WriteHistoryInput,
  ): Promise<void> {
    if (!uid || !id) throw new Error('Usuário ou transação ausente.');
    const cols = toTransactionColumns(normalizeUpdatePayload(data));
    if (Object.keys(cols).length === 0) return;
    const { error, changed } = await updateWithOrigin([id], cols, historyEvent?.origin ?? 'manual');
    if (error) fail('transaction_update', error, 'Não foi possível atualizar a transação.');
    notifyLocalWrite();
    if (changed.length === 0) failGone('Este lançamento não existe mais.');
  },

  async softDeleteTransactionWithHistory(uid: string, id: string, _historyEvent?: unknown): Promise<void> {
    if (!uid || !id) throw new Error('Usuário ou transação ausente.');
    const { error } = await getSupabase()
      .from('transactions')
      .update({ deleted_at: new Date().toISOString() })
      .eq('id', id)
      .is('deleted_at', null);
    if (error) fail('transaction_delete', error, 'Não foi possível excluir a transação.');
    notifyLocalWrite();
  },

  async deleteBatchTransactionsWithHistory(uid: string, transactions: Transaction[]): Promise<void> {
    if (!uid || !transactions.length) return;
    const now = new Date().toISOString();
    await writeInBlocks('transaction_delete_batch', 'Não foi possível excluir as transações.',
      blocksOf(transactions.map(tx => tx.id), CHUNK), ids => getSupabase()
        .from('transactions')
        .update({ deleted_at: now })
        .in('id', ids)
        .is('deleted_at', null));
  },

  /** Devolve os que ficaram de fora porque não existem mais. */
  async batchUpdateTransactionsWithHistory(
    uid: string,
    snapshot: BulkSnapshotItem[],
    updates: TransactionUpdateDTO,
    _correlationId?: string,
  ): Promise<string[]> {
    if (!uid || !snapshot.length) return [];
    const cols = toTransactionColumns(normalizeUpdatePayload(updates));
    if (Object.keys(cols).length === 0) return [];
    const ids = [...new Set(snapshot.map(item => item.id))];
    const saved = await writeInBlocks('transaction_bulk_update', 'Não foi possível atualizar as transações.',
      blocksOf(ids, RPC_CHUNK), block => updateWithOrigin(block, cols, 'bulk'));
    if (saved.length === 0) failGone('Os lançamentos não existem mais.');
    return leftOutOf(ids, saved);
  },

  /**
   * Desfaz uma edição em lote: cada transação volta para a categoria anterior. A que
   * recebeu outra categoria depois do lote, ou foi excluída, fica como está e é devolvida.
   */
  async batchUndoBulkUpdateTransactionsWithHistory(
    uid: string,
    snapshot: BulkSnapshotItem[],
    _correlationId?: string,
  ): Promise<string[]> {
    if (!uid) throw new Error('Usuário não autenticado.');
    if (!snapshot.length) return [];
    if (snapshot.some(item => !item.id)) throw new Error('Transação sem identificador.');
    const current = await activeCategories(snapshot.map(item => item.id))
      .catch((error: unknown) => fail('transaction_bulk_undo', error, 'Não foi possível desfazer a edição em lote.'));
    // Agrupa por categoria de destino: um UPDATE por categoria.
    const byCategory = new Map<string, string[]>();
    for (const item of snapshot) {
      const now = current.get(item.id);
      if (now === undefined) continue;
      if (item.newCategory !== undefined && now !== normalizeUpdatePayload({ category: item.newCategory })['category']) continue;
      const category = String(normalizeUpdatePayload({ category: item.oldCategory })['category']);
      byCategory.set(category, [...(byCategory.get(category) ?? []), item.id]);
    }
    const categoryOf = new Map<string[], string>();
    for (const [category, ids] of byCategory) {
      for (const block of blocksOf(ids, RPC_CHUNK)) categoryOf.set(block, category);
    }
    const saved = await writeInBlocks('transaction_bulk_undo', 'Não foi possível desfazer a edição em lote.',
      [...categoryOf.keys()], ids => updateWithOrigin(ids, { category: categoryOf.get(ids) }, 'bulk_undo'));
    return leftOutOf(snapshot.map(item => item.id), saved);
  },

  /**
   * Importação: insere em lotes. Linhas cujo import_hash já existe são contadas
   * como duplicadas (o índice único do banco é a garantia final). Um lançamento
   * excluído não conta: quem chama decide antes se ele volta (ImportButton).
   */
  async saveAllTransactions(uid: string, transactions: Array<Partial<Transaction>>): Promise<ImportResult> {
    if (!uid || !transactions.length) return { added: 0, duplicates: 0, invalid: 0 };
    // Mesma normalização e mesmo hash estável do importador Firebase (LedgerService):
    // reimportar o mesmo arquivo gera os mesmos import_hash e é deduplicado.
    const rows: Record<string, unknown>[] = [];
    let invalid = 0;
    for (const tx of transactions) {
      const input = transactionToLedgerInput(tx);
      const payload = normalizeImportTransaction(input);
      if (!payload) { invalid += 1; continue; }
      const cols = toTransactionColumns(payload as unknown as Record<string, unknown>);
      cols['import_hash'] = tx.importHash ?? await generateTransactionImportHash(uid, payload, input._importOccurrence);
      rows.push(cols);
    }

    if (rows.length > MAX_IMPORT_ROWS) {
      throw new Error(`Arquivo grande demais para uma importação (${rows.length} linhas). Divida em partes de até ${MAX_IMPORT_ROWS}.`);
    }

    /**
     * Separa o que é novo do que já existe. Só leituras, em blocos.
     * Mesmo FITID, conta, valor e tipo com OUTRA data é conflito (D5b): não grava
     * e avisa, em vez de presumir que é o mesmo lançamento.
     */
    const plan = async () => {
      let duplicates = 0;
      let conflicts = 0;
      const toInsert: Record<string, unknown>[] = [];
      const seenHash = new Set<string>();
      const seenFit = new Map<string, string>();
      for (let i = 0; i < rows.length; i += CHUNK) {
        const chunk = rows.slice(i, i + CHUNK);
        const hashes = chunk.map(r => r['import_hash']).filter((h): h is string => typeof h === 'string');
        const existing = new Set<string>();
        if (hashes.length) {
          const { data, error } = await getSupabase()
            .from('transactions')
            .select('import_hash')
            .in('import_hash', hashes)
            .is('deleted_at', null);
          if (error) fail('transaction_import', error, 'Não foi possível importar as transações.');
          for (const r of (data ?? []) as Array<{ import_hash: string | null }>) {
            if (r.import_hash) existing.add(r.import_hash);
          }
        }
        // O FITID pode se repetir em extratos de contas diferentes. Sem conta
        // identificada, não se pode presumir que seja o mesmo lançamento de uma conta cadastrada.
        const fitIds = [...new Set(chunk.map(r => r['fit_id']).filter((f): f is string => typeof f === 'string' && f !== ''))];
        const knownDates = new Map<string, Set<string>>();
        if (fitIds.length) {
          const { data, error } = await getSupabase()
            .from('transactions')
            .select('account_id, card_id, fit_id, value_cents, split_total_cents, type, date')
            .in('fit_id', fitIds)
            .is('deleted_at', null);
          if (error) fail('transaction_import', error, 'Não foi possível importar as transações.');
          for (const r of (data ?? []) as Array<{ account_id: string | null; card_id?: string | null; fit_id: string | null; value_cents: number | string; split_total_cents?: number | string | null; type: string; date?: string | null }>) {
            // Lançamento dividido: o extrato traz o valor de antes da divisão.
            const k = fitKey(fitScope(r.account_id, r.card_id), r.fit_id, r.split_total_cents ?? r.value_cents, r.type);
            const dates = knownDates.get(k) ?? new Set<string>();
            dates.add(String(r.date ?? '').slice(0, 10));
            knownDates.set(k, dates);
          }
        }
        for (const r of chunk) {
          const h = r['import_hash'];
          if (typeof h === 'string') {
            if (existing.has(h) || seenHash.has(h)) { duplicates += 1; continue; }
          }
          if (typeof r['fit_id'] === 'string' && r['fit_id'] !== '') {
            const k = fitKey(fitScope(r['account_id'], r['card_id']), r['fit_id'], r['value_cents'] as number | string, String(r['type']));
            const date = String(r['date'] ?? '').slice(0, 10);
            const dates = knownDates.get(k);
            const fileDate = seenFit.get(k);
            if (dates?.has(date) || fileDate === date) { duplicates += 1; continue; }
            if ((dates && dates.size > 0) || fileDate !== undefined) { conflicts += 1; continue; }
            seenFit.set(k, date);
          }
          if (typeof h === 'string') seenHash.add(h);
          toInsert.push(r);
        }
      }
      return { toInsert, duplicates, conflicts };
    };

    // D5a: um único INSERT com todas as linhas novas — o banco grava tudo ou nada.
    let attempt = await plan();
    if (attempt.toInsert.length === 0) {
      return { added: 0, duplicates: attempt.duplicates, invalid, ...(attempt.conflicts ? { conflicts: attempt.conflicts } : {}) };
    }
    let { data, error } = await getSupabase().from('transactions').insert(attempt.toInsert).select('id');
    if (error && (error as { code?: string }).code === UNIQUE_VIOLATION) {
      // Outra importação gravou parte das mesmas linhas no meio: refaz a conferência
      // e tenta mais uma vez, ainda tudo ou nada.
      attempt = await plan();
      if (attempt.toInsert.length === 0) {
        return { added: 0, duplicates: attempt.duplicates, invalid, ...(attempt.conflicts ? { conflicts: attempt.conflicts } : {}) };
      }
      ({ data, error } = await getSupabase().from('transactions').insert(attempt.toInsert).select('id'));
    }
    if (error) fail('transaction_import', error, 'Não foi possível importar as transações. Nada foi gravado.');
    const added = (data ?? []).length;
    notifyLocalWrite();
    const { duplicates, conflicts } = attempt;
    return { added, duplicates, invalid, ...(conflicts ? { conflicts } : {}) };

  },
};


// ─── Leitura em tempo real e criação (usadas pelo useTransactions) ─────────────

/** Escapa curingas do LIKE para a busca por descrição. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_]/g, ch => `\\${ch}`);
}

/**
 * Até onde a lista já foi carregada (janela + páginas antigas), compartilhado
 * entre a janela em tempo real e o `loadOlder` da mesma assinatura.
 */
interface LoadedExtent { rows: number }

/** Cursor da próxima página: a mesma consulta da janela, a partir de `offset`. */
interface SupabaseCursor { q: WindowQuery; offset: number; extent?: LoadedExtent | undefined }

/** Monta a consulta da janela com filtro e ordenação estáveis (id desempata). */
function windowQueryBuilder(q: WindowQuery) {
  let builder = getSupabase().from('transactions').select(TRANSACTION_COLUMNS).is('deleted_at', null);
  const term = q.term ?? '';
  if (term.length >= 2) {
    return builder.ilike('description', `%${escapeLike(term)}%`)
      .order('description', { ascending: true }).order('id', { ascending: true });
  }
  if (q.category) {
    builder = builder.eq('category', q.category);
  } else if (q.dateFrom && q.dateTo) {
    builder = builder.gte('date', q.dateFrom).lte('date', q.dateTo);
  } else {
    return builder.order('created_at', { ascending: false }).order('id', { ascending: false });
  }
  return builder.order('date', { ascending: false }).order('id', { ascending: false });
}

function windowPage(rows: TransactionRow[], q: WindowQuery, offset: number, extent?: LoadedExtent): WindowPage {
  const cursor: SupabaseCursor | null = rows.length > 0 ? { q, offset: offset + rows.length, extent } : null;
  return { docs: rows.map(mapTransactionRow), rawCount: rows.length, cursor };
}

let channelSeq = 0;

/** Espera após o último evento em tempo real antes de recarregar a janela. */
export const REALTIME_DEBOUNCE_MS = 400;

export const transactionGatewaySupabase: TransactionGateway = {
  subscribeWindow(uid, q, onNext, onError) {
    let active = true;
    let latest = 0;
    const extent: LoadedExtent = { rows: PAGE_SIZE };

    // Recarrega TUDO o que já foi carregado (não só a 1ª página): com paginação
    // por posição, uma inserção empurraria a linha da fronteira para fora da
    // janela e ela sumiria entre a janela e as páginas antigas guardadas no hook.
    // Busca em blocos de PAGE_SIZE (o PostgREST limita linhas por resposta).
    const run = async (): Promise<void> => {
      const request = ++latest;
      const rows: TransactionRow[] = [];
      let exhausted = false;
      // loadOlder pode ampliar a janela enquanto um bloco está em trânsito.
      for (let from = 0; from < extent.rows; from += PAGE_SIZE) {
        const { data, error } = await windowQueryBuilder(q).range(from, from + PAGE_SIZE - 1);
        if (!active || request !== latest) return;
        if (error) { onError(error); return; }
        const chunk = (data ?? []) as unknown as TransactionRow[];
        rows.push(...chunk);
        if (chunk.length < PAGE_SIZE) { exhausted = true; break; }
      }
      onNext({ ...windowPage(rows, q, 0, extent), coversLoaded: true, exhausted });
    };

    // Agrupa rajadas de eventos (ex.: importação de 1.000 linhas = 1.000 eventos)
    // numa recarga só, REALTIME_DEBOUNCE_MS depois do último evento.
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    const schedule = (): void => {
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => { debounceTimer = null; void run(); }, REALTIME_DEBOUNCE_MS);
    };
    // Voltou a conexão (rede móvel): eventos perdidos enquanto offline → recarrega.
    const onOnline = (): void => schedule();
    if (typeof window !== 'undefined') window.addEventListener('online', onOnline);
    localWriteListeners.add(schedule);

    void run();
    const channel = getSupabase()
      .channel(`transactions:${uid}:${++channelSeq}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'transactions', filter: `user_id=eq.${uid}` },
        () => { schedule(); })
      // Recarrega quando o canal entra (ou reentra após queda): cobre mudanças
      // entre a consulta inicial e a assinatura.
      .subscribe((status: string) => { if (status === 'SUBSCRIBED') void run(); });

    return () => {
      active = false;
      localWriteListeners.delete(schedule);
      if (debounceTimer !== null) clearTimeout(debounceTimer);
      if (typeof window !== 'undefined') window.removeEventListener('online', onOnline);
      void getSupabase().removeChannel(channel);
    };
  },

  /**
   * Próxima página com o MESMO filtro e ordem da janela (busca, categoria ou
   * período). Paginação por posição: linhas repetidas por mudança concorrente
   * são descartadas pelo id no hook. Amplia o alcance da janela em tempo real
   * para que as próximas recargas cubram também esta página.
   */
  async loadOlder(_uid, cursor) {
    const c = cursor as SupabaseCursor | null;
    if (!c || typeof c.offset !== 'number') return { docs: [], rawCount: 0, cursor: null };
    const { data, error } = await windowQueryBuilder(c.q).range(c.offset, c.offset + PAGE_SIZE - 1);
    if (error) throw error;
    const rows = (data ?? []) as unknown as TransactionRow[];
    if (c.extent) c.extent.rows = Math.max(c.extent.rows, c.offset + rows.length);
    return windowPage(rows, c.q, c.offset, c.extent);
  },

  async fetchOne(_uid, id) {
    const { data, error } = await getSupabase()
      .from('transactions')
      .select(TRANSACTION_COLUMNS)
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? mapTransactionRow(data as unknown as TransactionRow) : null;
  },

  create(uid, data, idempotencyKey) {
    return transactionRepoSupabase.createManualTransactionWithHistory(uid, data, idempotencyKey);
  },

  newId() {
    return crypto.randomUUID();
  },
};

/** Uma parte de um lançamento dividido: categoria e valor em centavos inteiros. */
export interface SplitPart {
  category: string;
  valueCents: number;
}

/**
 * Divide um lançamento entre categorias, numa transação só no banco. O original
 * fica com a 1ª parte; as outras viram lançamentos novos com o mesmo
 * split_group_id. A soma das partes precisa ser igual ao valor do lançamento.
 * Devolve os ids das partes na ordem enviada.
 */
export async function splitTransactionSupabase(transactionId: string, parts: readonly SplitPart[]): Promise<string[]> {
  const payload = parts.map(part => ({ category: part.category.trim(), value_cents: part.valueCents }));
  const { data, error } = await getSupabase().rpc('split_transaction', { p_id: transactionId, p_parts: payload });
  if (error) fail('transaction_update', error, 'Não foi possível dividir o lançamento.');
  notifyLocalWrite();
  return Array.isArray(data) ? data.map(String) : [];
}
