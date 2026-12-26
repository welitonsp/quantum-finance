import { useCallback, useEffect, useRef, useState } from 'react';
import {
  announceInformedValues, loadInformedValues, onInformedValuesChange, removeInformedValue, type InformedRow,
} from '../../hooks/supabase/investmentValues';
import { reloadWhenVisible } from '../../hooks/supabase/useSupabaseTable';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { reconcileAccountSupabase } from '../../shared/services/supabase/reconciliationSupabase';
import type { Centavos } from '../../shared/types/money';

export interface UseInformedValues {
  values: InformedRow[];
  loading: boolean;
  /** A leitura falhou: sem os saldos informados não dá para calcular. */
  failed: boolean;
  inform: (accountId: string, month: string, cents: Centavos) => Promise<void>;
  remove: (accountId: string, date: string) => Promise<void>;
}

/** Saldos que a pessoa informou, um por mês e por conta. Gravar avisa todas as telas. */
export function useInformedValues(uid: string): UseInformedValues {
  const [state, setState] = useState<{ uid: string; values: InformedRow[]; failed: boolean } | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async () => {
    const request = ++latest.current;
    try {
      const values = await loadInformedValues();
      if (request === latest.current) setState({ uid, values, failed: false });
    } catch (err) {
      if (request !== latest.current) return;
      logSanitizedFirebaseError('account_reconcile', err);
      setState({ uid, values: [], failed: true });
    }
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    void refresh();
    const stopLocal = onInformedValuesChange(uid, () => { void refresh(); });
    const stopVisible = reloadWhenVisible(() => { void refresh(); });
    return () => { latest.current += 1; stopLocal(); stopVisible(); };
  }, [uid, refresh]);

  const inform = useCallback(async (accountId: string, month: string, cents: Centavos) => {
    await reconcileAccountSupabase(accountId, month, cents);
    announceInformedValues(uid);
  }, [uid]);

  const remove = useCallback(async (accountId: string, date: string) => {
    try {
      await removeInformedValue(accountId, date);
    } catch (err) {
      logSanitizedFirebaseError('account_reconcile', err);
      throw err;
    }
    announceInformedValues(uid);
  }, [uid]);

  const current = state?.uid === uid ? state : null;
  return { values: current?.values ?? [], loading: !current, failed: current?.failed ?? false, inform, remove };
}
