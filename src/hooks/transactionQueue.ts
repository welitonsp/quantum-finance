import { transactionGateway } from './transactionGateway';
import type { Transaction } from '../shared/types/transaction';
import { type Centavos } from '../shared/types/money';
import { getFirebaseErrorCode, getUserFriendlyErrorMessage, type FirebaseErrorOperation } from '../shared/lib/firebaseErrorHandling';
import { normalizeTransaction } from './transactionNormalizer';

// ─── Bulk Update — tipo restrito (não expõe Partial<Transaction> livre) ────────
export type BulkUpdate = {
  category?: string;
};

// ─── SnapshotWindow — filtro server-side por intervalo de datas ───────────────
export type SnapshotWindow = {
  /** ISO date string YYYY-MM-DD — inclusive. */
  dateFrom: string;
  /** ISO date string YYYY-MM-DD — inclusive. */
  dateTo: string;
};

// ─── ServerSearchParams — busca server-side por prefixo de descrição ou categoria ─
export type ServerSearchParams = {
  /** Minimum 2 characters. Triggers prefix search on descriptionLower field. */
  term?: string;
  /** Exact category filter. Applied server-side when term is absent. */
  category?: string;
};

// ─── addBatchStreamed result ───────────────────────────────────────────────────
export type StreamedBatchResult = {
  succeeded: string[];
  failed: Array<{ item: Partial<Transaction>; error: Error }>;
};

// ─── Dead Letter Queue — ops descartadas após MAX_RETRIES ─────────────────────
export type DeadLetterOp = {
  type: 'add' | 'update' | 'delete' | 'deleteBatch';
  operation: FirebaseErrorOperation;
  failedAt: number;
};

// ─── Bulk Snapshot — estado anterior para undo em memória ─────────────────────
export type BulkSnapshot = {
  id:          string;
  oldCategory: string;
  before?: Record<string, unknown>;
  /** Categoria aplicada pelo bulk update — necessária para o log de undo (from → to). */
  newCategory?: string;
}[];

// ─── Constantes ───────────────────────────────────────────────────────────────

export const MAX_RETRIES       = 5;
export const RETRY_INTERVAL_MS = 5_000;

export function computeBackoffMs(attempt: number): number {
  const base   = 2_000;
  const cap    = 60_000;
  const jitter = Math.random() * 1_000;
  return Math.min(base * 2 ** (attempt - 1), cap) + jitter;
}

// ─── Op Types (sem any) ───────────────────────────────────────────────────────

export interface AddOp {
  type:            'add';
  tempId:          string;
  txId:            string;
  idempotencyKey:  string;
  data:            Partial<Transaction>;
  retries:         number;
  nextRetryAt:     number;
}
export interface UpdateOp {
  type:          'update';
  itemId:        string;
  data:          Partial<Transaction>;
  requestedData: Partial<Transaction>;
  previous:      Transaction | undefined;
  retries:       number;
  nextRetryAt:   number;
}
export interface DeleteOp {
  type:        'delete';
  itemId:      string;
  previous:    Transaction | undefined;
  /** Chamado quando o banco confirma. */
  onSaved?:    (() => void) | undefined;
  retries:     number;
  nextRetryAt: number;
}
export interface DeleteBatchOp {
  type:          'deleteBatch';
  ids:           string[];
  previousBatch: Transaction[];
  /** Quantos o banco já confirmou em tentativas que pararam no meio. */
  savedCount:    number;
  onSaved?:      (() => void) | undefined;
  retries:       number;
  nextRetryAt:   number;
}
export type Op = AddOp | UpdateOp | DeleteOp | DeleteBatchOp;

export interface PendingAddResolver {
  resolve: (realId: string) => void;
  reject: (error: Error) => void;
}

// ─── Return Type ──────────────────────────────────────────────────────────────

export interface UseTransactionsReturn {
  transactions:           Transaction[];
  loading:                boolean;
  error:                  Error | null;
  isBulkUpdating:         boolean;
  isUndoing:              boolean;
  hasUndoSnapshot:        boolean;
  // ── Paginação ────────────────────────────────────────────────────────────
  hasMoreTransactions:    boolean;
  isLoadingMore:          boolean;
  /** Quantas buscas de página falharam seguidas. */
  loadMoreFailures:       number;
  loadedCount:            number;
  loadMoreTransactions:   () => Promise<void>;
  // ── Operações ────────────────────────────────────────────────────────────
  add:                    (data: Partial<Transaction>) => Promise<string>;
  addBatch:               (items: Partial<Transaction>[]) => Promise<string[]>;
  addBatchStreamed:        (items: Partial<Transaction>[], onProgress?: (done: number, total: number) => void) => Promise<StreamedBatchResult>;
  remove:                 (id: string, onSaved?: () => void) => Promise<void>;
  removeBatch:            (ids: string[], onSaved?: () => void) => Promise<void>;
  update:                 (id: string, data: Partial<Transaction>) => Promise<void>;
  /** Devolve os ids que não mudaram: já tinham sido excluídos em outro lugar. */
  bulkUpdateTransactions: (ids: string[], updates: BulkUpdate) => Promise<readonly string[]>;
  /** Devolve os ids que ficaram como estão: mudaram de categoria depois do lote ou foram excluídos. */
  undoLastBulkUpdate:     () => Promise<readonly string[]>;
  clearBulkSnapshot:      () => void;
  deadLetterOps:          DeadLetterOp[];
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function makeTempId(): string {
  return `__temp_${Date.now()}_${Math.random().toString(36).slice(2)}`;
}

export function makeIdempotencyKey(): string {
  return crypto.randomUUID();
}

export function makeManualTransactionId(uid: string): string {
  return transactionGateway.newId(uid);
}

export function isTemp(id: string): boolean {
  return id.startsWith('__temp_');
}

export function getTxCentavos(tx: Partial<Transaction>): Centavos | undefined {
  const c = tx.value_cents;
  if (typeof c === 'number' && Number.isSafeInteger(c) && c >= 0) return c as Centavos;
  return undefined;
}


export async function fetchTransactionForHistory(uid: string, id: string): Promise<Transaction | undefined> {
  const tx = await transactionGateway.fetchOne(uid, id);
  return tx ? normalizeTransaction(tx) : undefined;
}

export function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export function shouldRetrySyncError(err: unknown): boolean {
  const code = getFirebaseErrorCode(err);
  const message = getErrorMessage(err).toLowerCase();
  if (code === 'failed-precondition') return false;
  if (code === 'permission-denied' || message.includes('permission')) return false;
  if (code === 'invalid-argument' || code === 'unauthenticated') return false;
  if (message.includes('transação inválida') || message.includes('atualização inválida')) return false;
  if (message.includes('invalid') || message.includes('inválid')) return false;
  return true;
}

export function userFacingSyncError(
  err: unknown,
  operation: FirebaseErrorOperation = 'transaction_sync',
): Error {
  return new Error(getUserFriendlyErrorMessage(err, operation));
}

export function debugSync(message: string, operation: FirebaseErrorOperation): void {
  if (!import.meta.env.DEV) return;
  console.warn('[useTransactions]', { operation, message });
}

export function operationFromQueueOp(type: Op['type']): FirebaseErrorOperation {
  switch (type) {
    case 'add':
      return 'transaction_add';
    case 'update':
      return 'transaction_update';
    case 'delete':
      return 'transaction_delete';
    case 'deleteBatch':
      return 'transaction_delete_batch';
  }
}
