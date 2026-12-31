import { useState, useCallback, useLayoutEffect, useRef } from 'react';
import { transactionGateway } from './transactionGateway';
import type { Transaction } from '../shared/types/transaction';
import { PAGE_SIZE, hasMorePages } from '../utils/transactionPagination';
import {
  getUserFriendlyErrorMessage,
  logSanitizedFirebaseError,
} from '../shared/lib/firebaseErrorHandling';
import { normalizeTransaction } from './useTransactions';
import toast from 'react-hot-toast';

export type PaginationResult = {
  hasMoreTransactions:    boolean;
  isLoadingMore:          boolean;
  /** Quantas buscas de página falharam seguidas; volta a zero quando uma dá certo. */
  loadMoreFailures:       number;
  loadMoreTransactions:   () => Promise<void>;
  /** Cursor ref — shared with the onSnapshot effect in useTransactions. */
  /** Cursor opaco do backend (documento no Firebase, created_at no Supabase). */
  lastPageDocRef:         React.MutableRefObject<unknown>;
  /** Accumulated older-page docs — shared with the onSnapshot merge logic. */
  olderPagesRef:          React.MutableRefObject<Transaction[]>;
  /** Guard ref against concurrent loadMore calls. */
  isLoadingMoreRef:       React.MutableRefObject<boolean>;
  setHasMoreTransactions: React.Dispatch<React.SetStateAction<boolean>>;
  setIsLoadingMore:       React.Dispatch<React.SetStateAction<boolean>>;
  resetPagination:        () => void;
};

/**
 * Encapsulates cursor-based pagination for transactions (via transactionGateway).
 * Owns page refs and loadMore logic; composes into useTransactions.
 */
export function useTransactionsPagination(
  uid: string,
  transactionsRef: React.MutableRefObject<Transaction[]>,
  setTransactions: React.Dispatch<React.SetStateAction<Transaction[]>>,
): PaginationResult {
  const lastPageDocRef   = useRef<unknown>(null);
  const olderPagesRef    = useRef<Transaction[]>([]);
  const isLoadingMoreRef = useRef(false);
  const windowVersion = useRef(0);

  useLayoutEffect(() => () => {
    windowVersion.current++;
    isLoadingMoreRef.current = false;
  }, [uid]);

  const [hasMoreTransactions, setHasMoreTransactions] = useState(false);
  const [isLoadingMore,       setIsLoadingMore]        = useState(false);

  const [loadMoreFailures,      setLoadMoreFailures]       = useState(0);

  const resetPagination = useCallback((): void => {
    windowVersion.current++;
    olderPagesRef.current    = [];
    lastPageDocRef.current   = null;
    isLoadingMoreRef.current = false;
    setHasMoreTransactions(false);
    setIsLoadingMore(false);
    setLoadMoreFailures(0);
  }, []);

  const loadMoreTransactions = useCallback(async (): Promise<void> => {
    if (!uid || isLoadingMoreRef.current || !lastPageDocRef.current) return;

    const version = windowVersion.current;
    isLoadingMoreRef.current = true;
    setIsLoadingMore(true);

    try {
      const page = await transactionGateway.loadOlder(uid, lastPageDocRef.current);
      if (version !== windowVersion.current) return;

      const newDocs = page.docs
        .map(tx => normalizeTransaction(tx))
        .filter(tx => tx.isDeleted !== true && !tx.deletedAt);

      if (page.rawCount > 0) {
        lastPageDocRef.current = page.cursor;
      }

      const existingIds = new Set(transactionsRef.current.map(tx => tx.id));
      const uniqueNew   = newDocs.filter(tx => !existingIds.has(tx.id));
      olderPagesRef.current = [...olderPagesRef.current, ...uniqueNew];

      setHasMoreTransactions(hasMorePages(PAGE_SIZE, page.rawCount));
      setLoadMoreFailures(0);

      if (uniqueNew.length > 0) {
        setTransactions(prev => {
          if (version !== windowVersion.current) return prev;
          const prevIds = new Set(prev.map(tx => tx.id));
          const deduped = uniqueNew.filter(tx => !prevIds.has(tx.id));
          return [...prev, ...deduped];
        });
      }
    } catch (err) {
      if (version !== windowVersion.current) return;
      logSanitizedFirebaseError('transaction_load_more', err);
      setLoadMoreFailures(n => n + 1);
      // Um aviso só: a nova tentativa troca este em vez de empilhar outro.
      toast.error(getUserFriendlyErrorMessage(err, 'transaction_load_more'), { id: 'transaction-load-more' });
    } finally {
      if (version === windowVersion.current) {
        isLoadingMoreRef.current = false;
        setIsLoadingMore(false);
      }
    }
  }, [uid, transactionsRef, setTransactions]);

  return {
    hasMoreTransactions,
    isLoadingMore,
    loadMoreFailures,
    loadMoreTransactions,
    lastPageDocRef,
    olderPagesRef,
    isLoadingMoreRef,
    setHasMoreTransactions,
    setIsLoadingMore,
    resetPagination,
  };
}
