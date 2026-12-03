import { useCallback, useEffect, useState } from 'react';
import { transactionRepo } from '../shared/services/transactionRepo';
import type { Transaction } from '../shared/types/transaction';

export interface AllTransactionsState {
  transactions: Transaction[];
  loading: boolean;
  error: boolean;
  reload: () => void;
}

/**
 * Histórico COMPLETO das transações, lido uma vez sob demanda.
 *
 * A lista da tela (`useTransactions`) carrega só a janela mais recente; telas
 * que somam o histórico inteiro (Informe de IR: custo de aquisição de anos
 * anteriores) precisam de todas as linhas, senão o resultado sai errado em
 * silêncio para quem tem muitos lançamentos.
 */
export function useAllTransactions(uid: string): AllTransactionsState {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState<boolean>(Boolean(uid));
  const [error, setError] = useState(false);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    if (!uid) {
      setTransactions([]);
      setLoading(false);
      return;
    }
    let active = true;
    setLoading(true);
    setError(false);
    transactionRepo.getTransactions(uid)
      .then(txs => { if (active) setTransactions(txs); })
      .catch(() => { if (active) setError(true); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [uid, version]);

  const reload = useCallback(() => setVersion(v => v + 1), []);

  return { transactions, loading, error, reload };
}
