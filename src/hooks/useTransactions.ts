import { useState, useEffect, useCallback, useRef } from 'react';
import { useTransactionsPagination } from './useTransactionsPagination';
import { transactionGateway } from './transactionGateway';
import { FirestoreService } from '../shared/services/FirestoreService';
import type { Transaction } from '../shared/types/transaction';
import { fromCentavos, type Centavos } from '../shared/types/money';
import { categorizeTransaction } from '../utils/aiCategorize';
import { categorizeWithAI } from '../services/AICategorizationService';
import { PAGE_SIZE, mergeTransactionPages } from '../utils/transactionPagination';
import { getUserFriendlyErrorMessage, logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import { generateSafeOperationId } from '../shared/lib/operationTrace';
import { outboxPut, outboxDelete, outboxList } from '../shared/lib/offlineOutbox';
import { todayLocalISO } from '../shared/lib/txDate';
import toast from 'react-hot-toast';
import { savedIdsOf } from '../shared/lib/partialBatch';
import { dismissBulkUndoToast } from './bulkUndoToast';
import {
  normalizeTransaction,
  normalizeWriteData,
  buildUpdateWriteData,
  sanitizeForHistory,
  computeChangedFields,
  toMillis,
} from './transactionNormalizer';
import {
  type BulkUpdate,
  type SnapshotWindow,
  type ServerSearchParams,
  type StreamedBatchResult,
  type DeadLetterOp,
  type BulkSnapshot,
  MAX_RETRIES,
  RETRY_INTERVAL_MS,
  computeBackoffMs,
  type Op,
  type PendingAddResolver,
  type UseTransactionsReturn,
  makeTempId,
  makeIdempotencyKey,
  makeManualTransactionId,
  isTemp,
  getTxCentavos,
  fetchTransactionForHistory,
  shouldRetrySyncError,
  userFacingSyncError,
  debugSync,
  operationFromQueueOp,
} from './transactionQueue';
// Re-export public API para compatibilidade com callers externos
export { normalizeTransaction, sanitizeForHistory } from './transactionNormalizer';

export type { BulkUpdate, SnapshotWindow, ServerSearchParams, StreamedBatchResult, DeadLetterOp, BulkSnapshot } from './transactionQueue';

// ─── Hook ─────────────────────────────────────────────────────────────────────

export function useTransactions(
  uid: string,
  userRules: import('./useCategoryRules').UserCategoryRule[] = [],
  snapshotWindow?: SnapshotWindow,
  serverSearch?: ServerSearchParams,
): UseTransactionsReturn {
  const [transactions,      setTransactions]      = useState<Transaction[]>([]);
  const [loading,           setLoading]           = useState(true);
  const [error,             setError]             = useState<Error | null>(null);
  const [isBulkUpdating,    setIsBulkUpdating]    = useState(false);
  const [isUndoing,         setIsUndoing]         = useState(false);
  const [hasUndoSnapshot,   setHasUndoSnapshot]   = useState(false);
  // ── Refs para guards sem recrear callbacks ────────────────────────────────
  const isBulkUpdatingRef  = useRef(false);
  const isUndoingRef       = useRef(false);
  const snapshotRef        = useRef<BulkSnapshot | null>(null);
  /** Espelho síncrono de `transactions` para leitura dentro de callbacks. */
  const transactionsRef    = useRef<Transaction[]>([]);

  // ── Paginação — delegada ao hook extraído ─────────────────────────────────
  const {
    hasMoreTransactions,
    isLoadingMore,
    loadMoreFailures,
    loadMoreTransactions,
    lastPageDocRef,
    olderPagesRef,
    setHasMoreTransactions,
    resetPagination,
  } = useTransactionsPagination(uid, transactionsRef, setTransactions);

  // ── Fila de sync ──────────────────────────────────────────────────────────
  const queueRef    = useRef<Op[]>([]);
  const processing  = useRef(false);
  const dlqRef      = useRef<DeadLetterOp[]>([]);
  const [deadLetterOps, setDeadLetterOps] = useState<DeadLetterOp[]>([]);

  /**
   * tempId → item optimista ainda não confirmado.
   * Guard de órfãos e merge do snapshot.
   */
  const pendingAdds = useRef(new Map<string, Transaction>());

  /**
   * tempId → callback disparado pelo processQueue quando o docId real está disponível.
   * Usado para aplicar a categoria da IA após o gravação.
   */
  const postAddCallbacks = useRef(new Map<string, (realId: string) => void>());
  const pendingAddResolvers = useRef(new Map<string, PendingAddResolver>());

  /**
   * IDs de itens com operação em voo (update / delete).
   * O snapshot ignora estes IDs enquanto a op não terminar.
   */
  const pendingIds  = useRef(new Set<string>());

  // ── onSnapshot (realtime + last-write-wins) ────────────────────────────────
  useEffect(() => {
    resetPagination();
    if (!uid) {
      setTransactions([]);
      setLoading(false);
      setError(null);
      return;
    }

    // Limpa estado de fila ao trocar de utilizador
    queueRef.current              = [];
    processing.current            = false;
    pendingAdds.current           = new Map();
    pendingIds.current            = new Set();
    postAddCallbacks.current      = new Map();
    pendingAddResolvers.current   = new Map();

    setLoading(true);
    setError(null);

    const searchTerm = (serverSearch?.term ?? '').trim().toLowerCase();
    const isTermSearch = searchTerm.length >= 2;
    const categoryFilter = serverSearch?.category?.trim() ?? '';
    const isCategorySearch = !isTermSearch && categoryFilter.length > 0;
    const windowQuery = isTermSearch
      ? { term: searchTerm }
      : isCategorySearch
        ? { category: categoryFilter }
        : snapshotWindow
          ? { dateFrom: snapshotWindow.dateFrom, dateTo: snapshotWindow.dateTo }
          : {};

    const unsub = transactionGateway.subscribeWindow(
      uid,
      windowQuery,
      page => {
        // ── Atualiza cursor e estado de "há mais" ────────────────────────────
        const snapLastDoc  = page.cursor;
        const snapIsFull   = page.rawCount >= PAGE_SIZE;

        // Uma janela completa substitui também qualquer página ainda em trânsito.
        if (!snapIsFull || (page.coversLoaded && page.exhausted === true)) {
          resetPagination();
        }

        if (page.coversLoaded && snapIsFull) {
          // A janela trouxe tudo o que já foi carregado: as páginas antigas
          // guardadas podem ter linhas excluídas ou fora do filtro — descarta.
          olderPagesRef.current  = [];
          lastPageDocRef.current = snapLastDoc;
          setHasMoreTransactions(page.exhausted !== true);
        } else if (!snapIsFull) {
          // Snapshot não cheio → ALL transações cabem na janela realtime.
          // Quaisquer páginas antigas carregadas estão cobertas (ou foram eliminadas).
          olderPagesRef.current  = [];
          lastPageDocRef.current = snapLastDoc;
          setHasMoreTransactions(false);
        } else if (olderPagesRef.current.length === 0) {
          // Snapshot cheio, ainda não carregámos páginas adicionais.
          lastPageDocRef.current = snapLastDoc;
          setHasMoreTransactions(true);
        }
        // Se snapIsFull && olderPagesRef não vazio: o cursor e hasMore foram
        // definidos pelo último loadMoreTransactions — não regredir.

        const remote: Transaction[] = page.docs
          .map(tx => normalizeTransaction(tx))
          .filter(tx => tx.isDeleted !== true && !tx.deletedAt);

        // Exclusão ainda na fila (ou esperando nova tentativa): a linha não volta à tela.
        const deleting = new Set(queueRef.current.flatMap(op =>
          (op.type === 'delete' ? [op.itemId] : op.type === 'deleteBatch' ? op.ids : [])));

        setTransactions(prev => {
          // Índice do estado local para O(1) lookup
          const localById = new Map(prev.map(tx => [tx.id, tx]));

          // ── Merge com last-write-wins ──────────────────────────────────────
          const merged: Transaction[] = remote.map(remoteTx => {
            // Nunca substituir itens com operação pendente (update/delete em voo)
            if (pendingIds.current.has(remoteTx.id)) {
              return localById.get(remoteTx.id) ?? remoteTx;
            }

            const localTx = localById.get(remoteTx.id);
            if (!localTx) return remoteTx; // novo item remoto

            // Last-write-wins: quem tem updatedAt mais recente vence
            const remoteMs = toMillis(remoteTx.updatedAt);
            const localMs  = toMillis(localTx.updatedAt);
            return remoteMs > localMs ? remoteTx : localTx;
          });

          // Preserva itens optimistas (tempId) não presentes no remoto
          const remoteIds    = new Set(remote.map(tx => tx.id));
          const stillPending = Array.from(pendingAdds.current.values())
            .filter(tx => !remoteIds.has(tx.id));

          // Funde páginas antigas, deduplicando contra a página realtime
          const uniqueOlder = mergeTransactionPages(
            [...stillPending, ...merged],
            olderPagesRef.current,
          ).slice([...stillPending, ...merged].length);

          return [...stillPending, ...merged, ...uniqueOlder].filter(tx => !deleting.has(tx.id));
        });

        setLoading(false);
        // A lista voltou a ser lida: a falha de uma recarga anterior não vale mais.
        setError(null);
      },
      err => {
        logSanitizedFirebaseError('transaction_snapshot', err);
        setError(new Error(getUserFriendlyErrorMessage(err, 'transaction_snapshot')));
        setLoading(false);
      }
    );

    return () => unsub();
  // snapshotWindow strings are primitives — safe as direct deps
  }, [uid, snapshotWindow?.dateFrom, snapshotWindow?.dateTo, resetPagination]);

  // ── Mantém transactionsRef sincronizado para leitura nos callbacks ─────────
  useEffect(() => { transactionsRef.current = transactions; }, [transactions]);

  // ── processQueue ───────────────────────────────────────────────────────────
  const processQueue = useCallback(async (): Promise<void> => {
    if (processing.current || !uid) return;
    processing.current = true;

    while (queueRef.current.length > 0) {
      const op = queueRef.current[0]!;

      // Aguarda janela de backoff antes de retentar
      if (op.nextRetryAt > Date.now()) break;

      // Descarta ops de add órfãos
      if (op.type === 'add' && !pendingAdds.current.has(op.tempId)) {
        pendingAddResolvers.current.get(op.tempId)?.reject(new Error('Movimentação otimista cancelada antes da confirmação.'));
        pendingAddResolvers.current.delete(op.tempId);
        queueRef.current.shift();
        continue;
      }

      try {
        switch (op.type) {
          case 'add': {
            debugSync('iniciando criação no banco', 'transaction_add');
            const realId = await transactionGateway.create(uid, op.data, op.idempotencyKey);
            debugSync('criação confirmada', 'transaction_add');
            // O batch já escreveu transação + history de forma atômica — sem log CREATE separado
            const aiCb = postAddCallbacks.current.get(op.tempId);
            if (aiCb) {
              postAddCallbacks.current.delete(op.tempId);
              aiCb(realId);
            }
            // F-11: criação confirmada no servidor → remove do outbox durável.
            void outboxDelete(op.idempotencyKey);
            // Remove item temporário; snapshot traz o item real com timestamps do servidor
            pendingAdds.current.delete(op.tempId);
            pendingAddResolvers.current.get(op.tempId)?.resolve(realId);
            pendingAddResolvers.current.delete(op.tempId);
            setTransactions(prev => prev.filter(tx => tx.id !== op.tempId));
            break;
          }
          case 'update':
            // updatedAt: serverTimestamp() sempre enviado pelo FirestoreService
            debugSync('iniciando atualização de movimentação', 'transaction_update');

            {
              const canonicalPrevious = await fetchTransactionForHistory(uid, op.itemId);
              const historySource = canonicalPrevious ?? op.previous;

              if (!historySource) {
                pendingIds.current.delete(op.itemId);
                break;
              }

              const writeData = buildUpdateWriteData(historySource, op.requestedData);
              const before = sanitizeForHistory(historySource);
              const after  = sanitizeForHistory({ ...historySource, ...writeData });
              await FirestoreService.updateTransactionWithHistory(uid, op.itemId, writeData, {
                before,
                after,
                changedFields: computeChangedFields(before, after),
                ...(typeof after['value_cents'] === 'number' ? { amount_cents: after['value_cents'] } : {}),
                ...(typeof after['category']   === 'string'  ? { category:     after['category']   } : {}),
              });
            }

            pendingIds.current.delete(op.itemId);
            break;
          case 'delete':
            if (op.previous) {
              const before = sanitizeForHistory(op.previous);
              await FirestoreService.softDeleteTransactionWithHistory(uid, op.itemId, {
                before,
                ...(typeof before['value_cents'] === 'number' ? { amount_cents: before['value_cents'] } : {}),
                ...(typeof before['category']   === 'string'  ? { category:     before['category']   } : {}),
              });
            } else {
              // Modelo A: fetch current state to build history when not in memory
              const fetched = await transactionGateway.fetchOne(uid, op.itemId);
              if (fetched) {
                const before = sanitizeForHistory(fetched);
                await FirestoreService.softDeleteTransactionWithHistory(uid, op.itemId, {
                  before,
                  ...(typeof before['value_cents'] === 'number' ? { amount_cents: before['value_cents'] } : {}),
                  ...(typeof before['category']   === 'string'  ? { category:     before['category']   } : {}),
                });
              }
            }
            pendingIds.current.delete(op.itemId);
            op.onSaved?.();
            break;
          case 'deleteBatch': {
            // Modelo A: always use WithHistory. Fetch orphan docs not in previousBatch.
            const snapIds = new Set(op.previousBatch.map(tx => tx.id));
            const orphanIds = op.ids.filter(id => !snapIds.has(id));
            let allTx: Transaction[] = [...op.previousBatch];
            if (orphanIds.length > 0) {
              const fetched = await Promise.all(
                orphanIds.map(id => transactionGateway.fetchOne(uid, id))
              );
              allTx = [...allTx, ...(fetched.filter(Boolean) as Transaction[])];
            }
            if (allTx.length > 0) {
              await FirestoreService.deleteBatchTransactionsWithHistory(uid, allTx);
            }
            op.ids.forEach(id => pendingIds.current.delete(id));
            op.onSaved?.();
            break;
          }
        }
        queueRef.current.shift();

      } catch (err) {
        op.retries++;
        const operation = operationFromQueueOp(op.type);
        logSanitizedFirebaseError(operation, err);

        // Parte do lote já saiu no banco: só o resto é repetido ou volta à lista.
        if (op.type === 'deleteBatch') {
          const saved = new Set(savedIdsOf(err));
          op.ids = op.ids.filter(id => !saved.has(id));
          op.previousBatch = op.previousBatch.filter(tx => !saved.has(tx.id));
          op.savedCount += saved.size;
          saved.forEach(id => pendingIds.current.delete(id));
        }

        if (op.retries >= MAX_RETRIES || !shouldRetrySyncError(err)) {
          console.warn('[SyncQueue] operação descartada após tentativas', { operation });
          const dlqEntry: DeadLetterOp = { type: op.type, operation, failedAt: Date.now() };
          dlqRef.current = [...dlqRef.current, dlqEntry];
          setDeadLetterOps([...dlqRef.current]);
          const finalError = userFacingSyncError(err, operation);
          const hasAwaiter = op.type === 'add' && pendingAddResolvers.current.has(op.tempId);
          if (op.type === 'deleteBatch' && op.savedCount > 0) {
            toast.error(`${op.savedCount} de ${op.savedCount + op.ids.length} lançamentos foram excluídos. ${op.ids.length === 1 ? 'O que faltou continua' : `Os outros ${op.ids.length} continuam`} na lista: tente de novo.`);
          } else if (!hasAwaiter) toast.error(finalError.message);

          // Rollback + limpa pendingIds
          if (op.type === 'add') {
            // F-11: descarte definitivo → remove do outbox durável (não re-replicar).
            void outboxDelete(op.idempotencyKey);
            postAddCallbacks.current.delete(op.tempId);
            pendingAddResolvers.current.get(op.tempId)?.reject(finalError);
            pendingAddResolvers.current.delete(op.tempId);
            pendingAdds.current.delete(op.tempId);
            setTransactions(prev => prev.filter(tx => tx.id !== op.tempId));

          } else if (op.type === 'update' && op.previous !== undefined) {
            const restored = op.previous;
            pendingIds.current.delete(op.itemId);
            setTransactions(prev =>
              prev.map(tx => tx.id === op.itemId ? restored : tx)
            );

          } else if (op.type === 'delete' && op.previous !== undefined) {
            const restored = op.previous;
            pendingIds.current.delete(op.itemId);
            setTransactions(prev => [restored, ...prev]);

          } else if (op.type === 'deleteBatch') {
            op.ids.forEach(id => pendingIds.current.delete(id));
            if (op.previousBatch.length > 0) {
              const restoredBatch = op.previousBatch;
              setTransactions(prev => {
                const listed = new Set(prev.map(tx => tx.id));
                return [...restoredBatch.filter(tx => !listed.has(tx.id)), ...prev];
              });
            }
          }

          queueRef.current.shift();
        } else {
          op.nextRetryAt = Date.now() + computeBackoffMs(op.retries);
          break; // retry após janela de backoff
        }
      }
    }

    processing.current = false;
  }, [uid]);

  // ── Ref estável para event listeners ──────────────────────────────────────
  const processQueueRef = useRef(processQueue);
  useEffect(() => { processQueueRef.current = processQueue; }, [processQueue]);

  // ── Retry: online event + polling ─────────────────────────────────────────
  useEffect(() => {
    const trigger = (): void => { void processQueueRef.current(); };
    const onOnline = (): void => {
      // Rede voltou — reseta backoff de todas as ops pendentes para retomada imediata
      queueRef.current.forEach(op => { op.nextRetryAt = 0; });
      void processQueueRef.current();
    };
    window.addEventListener('online', onOnline);
    const timer = setInterval(trigger, RETRY_INTERVAL_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, []);

  // ── enqueue ────────────────────────────────────────────────────────────────
  const enqueue = useCallback((op: Op): void => {
    queueRef.current.push(op);
    void processQueue();
  }, [processQueue]);

  // ── ADD — Optimistic + enqueue ────────────────────────────────────────────
  const add = useCallback(async (data: Partial<Transaction>): Promise<string> => {
    if (!uid) throw new Error('[useTransactions][add] UID ausente.');

    // 1. Deterministic categorization — never overwrite a set value
    const enriched: Partial<Transaction> = normalizeWriteData(data);
    if (!enriched.category && enriched.description) {
      // FIX P0.1: regras do usuário aplicadas antes do histórico/dicionário
      const suggested = categorizeTransaction(enriched.description, transactionsRef.current, userRules, enriched.type);
      if (suggested) enriched.category = suggested;
    }

    const now    = Date.now();
    const tempId = makeTempId();
    const txId   = makeManualTransactionId(uid);
    const optimisticCentavos = getTxCentavos(enriched) ?? (0 as Centavos);
    const optimistic: Transaction = {
      description: '',
      value:       fromCentavos(optimisticCentavos),
      value_cents: optimisticCentavos,
      type:        'saida',
      category:    'Outros',
      date:        todayLocalISO(),
      ...enriched,
      id:        tempId,
      uid,
      // Timestamps locais para LWW até serverTimestamp() chegar via snapshot
      createdAt: now,
      updatedAt: now,
    } as Transaction;

    // 2. AI fallback — only when deterministic returned nothing; fire-and-forget after Firestore write
    if (!enriched.category && enriched.description) {
      const desc            = enriched.description;
      const capturedUid     = uid;
      const initialCategory = optimistic.category;
      postAddCallbacks.current.set(tempId, (realId: string) => {
        void categorizeWithAI(desc).then(aiCat => {
          // Guard: only update when AI returned something meaningful
          if (aiCat && aiCat !== 'Outros') {
            void FirestoreService.updateTransactionWithHistory(capturedUid, realId, { category: aiCat }, {
              before:        { category: initialCategory },
              after:         { category: aiCat },
              changedFields: ['category'],
              origin:        'ai',
              category:      aiCat,
              amount_cents:  Number(optimisticCentavos),
            }).catch(error => {
              logSanitizedFirebaseError('ai_category', error);
            });
          }
        });
      });
    }

    pendingAdds.current.set(tempId, optimistic);
    setTransactions(prev => [optimistic, ...prev]);

    // F-11: persiste a intenção de criação num outbox durável (IndexedDB) ANTES de
    // enfileirar. Se o app for recarregado/fechado offline, a criação é reproduzida
    // ao voltar online (o banco evita repetição por idempotencyKey).
    const idempotencyKey = makeIdempotencyKey();
    void outboxPut({ idempotencyKey, uid, data: enriched as Record<string, unknown>, createdAt: now });

    return new Promise<string>((resolve, reject) => {
      pendingAddResolvers.current.set(tempId, { resolve, reject });
      enqueue({ type: 'add', tempId, txId, idempotencyKey, data: enriched, retries: 0, nextRetryAt: 0 });
    });
  }, [uid, enqueue]);

  // ── Replay do outbox durável (F-11) ────────────────────────────────────────
  // Ao (re)montar com uid, reproduz criações pendentes que ficaram no IndexedDB
  // (ex.: app fechado offline). Reusa a máquina otimista; dedup por idempotencyKey.
  const replayOutbox = useCallback(async (): Promise<void> => {
    if (!uid) return;
    const entries = await outboxList(uid);
    for (const entry of entries) {
      const now    = Date.now();
      const tempId = makeTempId();
      const txId   = makeManualTransactionId(uid);
      const cents  = getTxCentavos(entry.data) ?? (0 as Centavos);
      const optimistic = {
        description: '', value: fromCentavos(cents), value_cents: cents,
        type: 'saida', category: 'Outros', date: todayLocalISO(),
        ...entry.data, id: tempId, uid, createdAt: now, updatedAt: now,
      } as Transaction;
      pendingAdds.current.set(tempId, optimistic);
      setTransactions(prev => [optimistic, ...prev]);
      pendingAddResolvers.current.set(tempId, { resolve: () => {}, reject: () => {} });
      enqueue({ type: 'add', tempId, txId, idempotencyKey: entry.idempotencyKey, data: entry.data as Partial<Transaction>, retries: 0, nextRetryAt: 0 });
    }
  }, [uid, enqueue]);

  useEffect(() => {
    if (!uid) return;
    void replayOutbox();
  }, [uid, replayOutbox]);

  // ── UPDATE — Optimistic + enqueue ─────────────────────────────────────────
  const update = useCallback(async (id: string, data: Partial<Transaction>): Promise<void> => {
    if (!uid || !id) throw new Error('[useTransactions][update] UID ou ID ausente.');
    if (isTemp(id)) return; // aguarda confirmação do add

    const current = transactionsRef.current.find(tx => tx.id === id);
    const previous = current;
    const requestedData = normalizeWriteData(data);
    const normalizedData = buildUpdateWriteData(current, data);

    // Regista como pendente antes do optimistic update
    pendingIds.current.add(id);

    setTransactions(prev => {
      return prev.map(tx =>
        tx.id === id
          // updatedAt local em ms; será substituído por serverTimestamp() no snapshot
          ? { ...tx, ...normalizedData, updatedAt: Date.now() } as Transaction
          : tx
      );
    });

    enqueue({ type: 'update', itemId: id, data: normalizedData, requestedData, previous, retries: 0, nextRetryAt: 0 });
  }, [uid, enqueue]);

  // ── REMOVE — Optimistic + enqueue ─────────────────────────────────────────
  const remove = useCallback(async (id: string, onSaved?: () => void): Promise<void> => {
    if (!uid || !id) throw new Error('[useTransactions][remove] UID ou ID ausente.');

    if (isTemp(id)) {
      // Cancela add pendente sem enfileirar delete
      pendingAdds.current.delete(id);
      setTransactions(prev => prev.filter(tx => tx.id !== id));
      onSaved?.();
      return;
    }

    pendingIds.current.add(id);

    const previous = transactionsRef.current.find(tx => tx.id === id);
    setTransactions(prev => {
      return prev.filter(tx => tx.id !== id);
    });

    enqueue({ type: 'delete', itemId: id, previous, onSaved, retries: 0, nextRetryAt: 0 });
  }, [uid, enqueue]);

  // ── ADD BATCH — Optimistic UI + enqueue (1 processQueue trigger) ──────────
  const addBatch = useCallback(async (items: Partial<Transaction>[]): Promise<string[]> => {
    if (!uid) throw new Error('[useTransactions][addBatch] UID ausente.');
    if (!items.length) return [];

    const now       = Date.now();
    const tempIds:     string[]      = [];
    const optimistics: Transaction[] = [];

    items.forEach(data => {
      // 1. Deterministic categorization — never overwrite a set value
      const enriched: Partial<Transaction> = normalizeWriteData(data);
      if (!enriched.category && enriched.description) {
        // FIX P0.1: regras do usuário aplicadas antes do histórico/dicionário
      const suggested = categorizeTransaction(enriched.description, transactionsRef.current, userRules, enriched.type);
        if (suggested) enriched.category = suggested;
      }

      const tempId: string = makeTempId();
      const txId:   string = makeManualTransactionId(uid);
      const optimisticCentavos = getTxCentavos(enriched) ?? (0 as Centavos);
      const optimistic: Transaction = {
        description: '',
        value:       fromCentavos(optimisticCentavos),
        value_cents: optimisticCentavos,
        type:        'saida',
        category:    'Outros',
        date:        todayLocalISO(),
        ...enriched,
        id:        tempId,
        uid,
        createdAt: now,
        updatedAt: now,
      } as Transaction;

      // 2. AI fallback per item — concurrency controlled by AICategorizationService
      if (!enriched.category && enriched.description) {
        const desc            = enriched.description;
        const capturedUid     = uid;
        const initialCategory = optimistic.category;
        postAddCallbacks.current.set(tempId, (realId: string) => {
          void categorizeWithAI(desc).then(aiCat => {
            if (aiCat && aiCat !== 'Outros') {
              void FirestoreService.updateTransactionWithHistory(capturedUid, realId, { category: aiCat }, {
                before:        { category: initialCategory },
                after:         { category: aiCat },
                changedFields: ['category'],
                origin:        'ai',
                category:      aiCat,
                amount_cents:  Number(optimisticCentavos),
              }).catch(error => {
                logSanitizedFirebaseError('ai_category', error);
              });
            }
          });
        });
      }

      pendingAdds.current.set(tempId, optimistic);
      optimistics.push(optimistic);
      tempIds.push(tempId);
      // Push directly to avoid N processQueue triggers; one call below handles all
      queueRef.current.push({ type: 'add', tempId, txId, idempotencyKey: makeIdempotencyKey(), data: enriched, retries: 0, nextRetryAt: 0 });
    });

    setTransactions(prev => [...optimistics, ...prev]);
    void processQueue();

    return tempIds;
  }, [uid, processQueue]);

  // ── ADD BATCH STREAMED — Chunked async import com progress callback ────────
  const addBatchStreamed = useCallback(async (
    items: Partial<Transaction>[],
    onProgress?: (done: number, total: number) => void,
  ): Promise<StreamedBatchResult> => {
    if (!uid) throw new Error('[useTransactions][addBatchStreamed] UID ausente.');
    if (!items.length) return { succeeded: [], failed: [] };

    const CHUNK_SIZE = 10;
    const succeeded: string[]                                    = [];
    const failed: StreamedBatchResult['failed']                  = [];

    for (let i = 0; i < items.length; i += CHUNK_SIZE) {
      const chunk = items.slice(i, i + CHUNK_SIZE);

      const results = await Promise.allSettled(
        chunk.map(item => add(item))
      );

      results.forEach((result, j) => {
        const item = chunk[j]!;
        if (result.status === 'fulfilled') {
          succeeded.push(result.value);
        } else {
          failed.push({ item, error: result.reason instanceof Error ? result.reason : new Error(String(result.reason)) });
        }
      });

      onProgress?.(Math.min(i + CHUNK_SIZE, items.length), items.length);

      // Cede ao event loop entre chunks para não bloquear a UI
      await new Promise<void>(resolve => { queueMicrotask(resolve); });
    }

    return { succeeded, failed };
  }, [uid, add]);

  // ── REMOVE BATCH — Optimistic + enqueue ───────────────────────────────────
  const removeBatch = useCallback(async (ids: string[], onSaved?: () => void): Promise<void> => {
    if (!uid || !ids.length) return;

    const idSet   = new Set(ids);
    const tempIds = ids.filter(id => isTemp(id));
    const realIds = ids.filter(id => !isTemp(id));

    // Cancela adds pendentes sem enfileirar
    tempIds.forEach(tid => pendingAdds.current.delete(tid));

    // Marca IDs reais como pendentes
    realIds.forEach(id => pendingIds.current.add(id));

    const previousBatch = transactionsRef.current.filter(tx => idSet.has(tx.id) && !isTemp(tx.id));

    setTransactions(prev => {
      return prev.filter(tx => !idSet.has(tx.id));
    });

    if (realIds.length > 0) {
      enqueue({ type: 'deleteBatch', ids: realIds, previousBatch, savedCount: 0, onSaved, retries: 0, nextRetryAt: 0 });
    } else {
      onSaved?.();
    }
  }, [uid, enqueue]);

  // ── clearBulkSnapshot — exposto para o timer de 10s do toast ─────────────
  const clearBulkSnapshot = useCallback((): void => {
    if (!snapshotRef.current) return;
    snapshotRef.current = null;
    setHasUndoSnapshot(false);
  }, []);

  // ── BULK UPDATE — Snapshot → Chunking 500 → loading guard ─────────────────
  const bulkUpdateTransactions = useCallback(async (
    ids: string[],
    updates: BulkUpdate
  ): Promise<readonly string[]> => {
    if (!uid || !ids.length) return [];

    // Captura snapshot ANTES do update (lê ref síncrono para evitar stale closure)
    // newCategory registada para permitir log replayable no undo (from → to)
    const snap: BulkSnapshot = ids.reduce<BulkSnapshot>((acc, id) => {
      const tx = transactionsRef.current.find(t => t.id === id);
      if (tx) {
        const before = sanitizeForHistory(tx);
        before['category'] = tx.category ?? 'Outros';
        if (typeof tx.value_cents !== 'number') delete before['value_cents'];

        const item: BulkSnapshot[number] = { id, oldCategory: tx.category ?? 'Outros', before };
        if (updates.category !== undefined) item.newCategory = updates.category;
        acc.push(item);
      }
      return acc;
    }, []);

    snapshotRef.current = snap;
    setHasUndoSnapshot(snap.length > 0);
    dismissBulkUndoToast();

    isBulkUpdatingRef.current = true;
    setIsBulkUpdating(true);
    let fullSnap: BulkSnapshot = [...snap];
    try {
      const bulkCorrId = generateSafeOperationId('bulk');

      // Modelo A: always use WithHistory. Fetch orphan docs not in memory snap.
      const snapIds = new Set(snap.map(s => s.id));
      const orphanIds = ids.filter(id => !snapIds.has(id));
      if (orphanIds.length > 0) {
        const fetched = await Promise.all(
          orphanIds.map(async id => {
            const tx = await transactionGateway.fetchOne(uid, id);
            if (!tx) return null;
            const before = sanitizeForHistory(tx);
            before['category'] = tx.category ?? 'Outros';
            if (typeof tx.value_cents !== 'number') delete before['value_cents'];
            const item: BulkSnapshot[number] = { id, oldCategory: tx.category ?? 'Outros', before };
            if (updates.category !== undefined) item.newCategory = updates.category;
            return item;
          })
        );
        fullSnap = [...fullSnap, ...(fetched.filter(Boolean) as BulkSnapshot)];
      }
      const requested = new Set(fullSnap.map(item => item.id));
      const leftOut = new Set(ids.filter(id => !requested.has(id)));
      if (fullSnap.length > 0) {
        const gone = await FirestoreService.batchUpdateTransactionsWithHistory(uid, fullSnap, updates, bulkCorrId);
        gone.forEach(id => leftOut.add(id));
      }
      // Só o que o banco mudou pode ser desfeito.
      const changed = fullSnap.filter(item => !leftOut.has(item.id));
      snapshotRef.current = changed.length > 0 ? changed : null;
      setHasUndoSnapshot(changed.length > 0);
      return [...leftOut];

    } catch (err) {
      // Só o que o banco confirmou pode ser desfeito; sem nada confirmado, descarta.
      const saved = new Set(savedIdsOf(err));
      const changed = fullSnap.filter(item => saved.has(item.id));
      snapshotRef.current = changed.length > 0 ? changed : null;
      setHasUndoSnapshot(changed.length > 0);
      throw err;
    } finally {
      isBulkUpdatingRef.current = false;
      setIsBulkUpdating(false);
    }
  }, [uid]);

  // ── UNDO — Reverte categorias via snapshot em memória ─────────────────────
  const undoLastBulkUpdate = useCallback(async (): Promise<readonly string[]> => {
    // Guards via refs (sem recriação de callback)
    if (!snapshotRef.current || isBulkUpdatingRef.current || isUndoingRef.current) return [];
    if (!uid) return [];

    const snap = snapshotRef.current;

    isUndoingRef.current = true;
    setIsUndoing(true);

    try {
      const undoCorrId = generateSafeOperationId('undo');
      const kept = await FirestoreService.batchUndoBulkUpdateTransactionsWithHistory(uid, snap, undoCorrId);
      snapshotRef.current = null;
      setHasUndoSnapshot(false);
      return kept;
    } catch (err) {
      // Tentar de novo desfaz só o que ainda falta.
      const saved = new Set(savedIdsOf(err));
      if (saved.size > 0) snapshotRef.current = snap.filter(item => !saved.has(item.id));
      throw err;
    } finally {
      isUndoingRef.current = false;
      setIsUndoing(false);
    }
  }, [uid]);

  return {
    transactions,
    loading,
    error,
    isBulkUpdating,
    isUndoing,
    hasUndoSnapshot,
    // When snapshotWindow is active, pagination is incompatible (snapshot uses
    // orderBy('date') while loadMoreTransactions cursor uses orderBy('createdAt')).
    // Block loadMore to prevent invalid cross-index cursor reads.
    hasMoreTransactions: snapshotWindow ? false : hasMoreTransactions,
    isLoadingMore: snapshotWindow ? false : isLoadingMore,
    loadMoreFailures: snapshotWindow ? 0 : loadMoreFailures,
    loadedCount: transactions.filter(tx => !isTemp(tx.id)).length,
    loadMoreTransactions: snapshotWindow ? (async () => Promise.resolve()) : loadMoreTransactions,
    add,
    addBatch,
    addBatchStreamed,
    remove,
    removeBatch,
    update,
    bulkUpdateTransactions,
    undoLastBulkUpdate,
    clearBulkSnapshot,
    deadLetterOps,
  };
}
