import { useCallback, useEffect, useRef, useState } from 'react';
import { DATA_BACKEND } from '../../../shared/config/backend';
import { getSupabase } from '../../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import { reloadWhenVisible } from '../../../hooks/supabase/useSupabaseTable';
import { sameAliasEvent, validConfirmedFamily, type ProductAlias, type ProductAliasEvent } from '../lib/productAlias';

export const PRODUCT_ALIAS_MEMORY_ENABLED =
  DATA_BACKEND === 'supabase' && import.meta.env.VITE_ENABLE_PRODUCT_ALIAS_MEMORY === 'true';
const LIMIT = 1000;
const VIEW = 'shopping_product_aliases_current';
const EVENTS = 'shopping_product_alias_events';
const COLUMNS = 'id, scope, source_description, description_key, issuer_cnpj, fiscal_code, family, category, created_at';
const EVENT_COLUMNS = 'request_id, scope, source_description, description_key, issuer_cnpj, fiscal_code, event_type, family, category';

export interface ProductAliasMemory {
  enabled: boolean;
  ready: boolean;
  loading: boolean;
  aliases: readonly ProductAlias[];
  record: (event: ProductAliasEvent) => Promise<void>;
  refresh: () => Promise<boolean>;
}

function readableAlias(row: unknown): row is ProductAlias {
  if (!row || typeof row !== 'object') return false;
  const alias = row as ProductAlias;
  return typeof alias.id === 'string' && typeof alias.source_description === 'string' &&
    typeof alias.description_key === 'string' && typeof alias.family === 'string' &&
    typeof alias.category === 'string' && validConfirmedFamily(alias.family, alias.category) &&
    typeof alias.created_at === 'string' &&
    ((alias.scope === 'description' && alias.issuer_cnpj === null && alias.fiscal_code === null) ||
      (alias.scope === 'issuer' && typeof alias.issuer_cnpj === 'string' && typeof alias.fiscal_code === 'string'));
}

export function useProductAliasMemory(uid: string): ProductAliasMemory {
  const [state, setState] = useState<{ uid: string; ready: boolean; loading: boolean; aliases: ProductAlias[] }>(
    { uid: '', ready: false, loading: false, aliases: [] },
  );
  const uidRef = useRef(uid);
  uidRef.current = uid;
  const sequence = useRef(0);

  const refresh = useCallback(async (): Promise<boolean> => {
    if (!PRODUCT_ALIAS_MEMORY_ENABLED || !uid) return false;
    const request = ++sequence.current;
    setState({ uid, ready: false, loading: true, aliases: [] });
    try {
      const { data, error, count } = await getSupabase().from(VIEW)
        .select(COLUMNS, { count: 'exact' }).eq('user_id', uid)
        .order('created_at', { ascending: false }).limit(LIMIT);
      if (request !== sequence.current || uidRef.current !== uid) return false;
      if (error || !Array.isArray(data) || count !== data.length || !data.every(readableAlias)) {
        if (error) logSanitizedFirebaseError('product_alias_load', error);
        setState({ uid, ready: false, loading: false, aliases: [] });
        return false;
      }
      setState({ uid, ready: true, loading: false, aliases: data });
      return true;
    } catch (error) {
      if (request !== sequence.current || uidRef.current !== uid) return false;
      logSanitizedFirebaseError('product_alias_load', error);
      setState({ uid, ready: false, loading: false, aliases: [] });
      return false;
    }
  }, [uid]);

  useEffect(() => {
    if (!PRODUCT_ALIAS_MEMORY_ENABLED || !uid) return;
    void refresh();
    const stop = reloadWhenVisible(() => { void refresh(); });
    return () => { sequence.current++; stop(); };
  }, [uid, refresh]);

  const record = useCallback(async (event: ProductAliasEvent): Promise<void> => {
    if (!PRODUCT_ALIAS_MEMORY_ENABLED || !uid || uidRef.current !== uid) throw new Error('Memória indisponível.');
    // A gravação é somente um evento; nunca modifica notas ou observações.
    const { error } = await getSupabase().from(EVENTS).insert(event);
    if (error) {
      if (error.code === '23505') {
        const existing = await getSupabase().from(EVENTS).select(EVENT_COLUMNS)
          .eq('user_id', uid).eq('request_id', event.request_id).maybeSingle();
        if (existing.error || !sameAliasEvent(event, existing.data)) {
          throw new Error('Não foi possível confirmar a correção.');
        }
      } else {
        logSanitizedFirebaseError('product_alias_save', error);
        throw new Error('Não foi possível registrar a correção.');
      }
    }
    if (uidRef.current !== uid || !await refresh()) {
      throw new Error('Não foi possível verificar a gravação. Tente novamente com a mesma correção.');
    }
  }, [uid, refresh]);

  const current = state.uid === uid;
  return {
    enabled: PRODUCT_ALIAS_MEMORY_ENABLED,
    ready: PRODUCT_ALIAS_MEMORY_ENABLED && current && state.ready,
    loading: PRODUCT_ALIAS_MEMORY_ENABLED && !!uid && (!current || state.loading),
    aliases: current && state.ready ? state.aliases : [],
    record, refresh,
  };
}
