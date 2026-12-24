// Linha do tempo de auditoria no Supabase (view public.audit_timeline).
// A view junta os históricos gravados pelos gatilhos do banco; a RLS de cada
// tabela vale para a leitura (security_invoker). Views não entram no Realtime,
// então recarregamos ao montar e quando a aba volta a ficar visível.
import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { AuditView, UseAuditLogsReturn } from '../useAuditLogs';
import { reloadWhenVisible } from './useSupabaseTable';

export const AUDIT_TIMELINE_PAGE_SIZE = 50;

export interface AuditTimelineRow {
  id: string;
  entity: string | null;
  action: string | null;
  origin: string | null;
  label: string | null;
  created_at: string | null;
}

const ENTITY_LABELS: Record<string, string> = {
  transactions: 'Transação',
  transaction_purges: 'Lançamentos',
  accounts: 'Conta',
  categories: 'Categoria',
  category_rules: 'Regra de categoria',
  budgets: 'Orçamento',
  goals: 'Meta',
  debts: 'Dívida',
  assets: 'Bem',
  recurring_tasks: 'Recorrente',
};

const ACTION_LABELS: Record<string, string> = {
  CREATE: 'criação',
  UPDATE: 'edição',
  DELETE: 'exclusão',
  SOFT_DELETE: 'exclusão',
  RESTORE: 'restauração',
  BULK_UPDATE: 'recategorização em lote',
  UNDO_BULK_UPDATE: 'desfazer lote',
  TRANSFER: 'transferência',
};

const ORIGIN_LABELS: Record<string, string> = {
  ai: 'pelo Agente',
  import: 'por importação',
  bulk: 'em lote',
  reconcile: 'na conciliação',
  system: 'pelo sistema',
};

export function mapAuditTimelineRow(row: AuditTimelineRow): AuditView {
  const entity = ENTITY_LABELS[row.entity ?? ''] ?? 'Registro';
  const action = row.entity === 'transaction_purges'
    ? 'exclusão definitiva por período'
    : ACTION_LABELS[row.action ?? ''] ?? 'alteração';
  const origin = ORIGIN_LABELS[row.origin ?? ''];
  const label = row.label?.trim();
  const subtitle = [label || 'Sem descrição', origin].filter(Boolean).join(' • ');
  const ms = row.created_at ? Date.parse(row.created_at) : Number.NaN;
  return {
    id: row.id,
    title: `${entity}: ${action}`,
    subtitle,
    timestamp: Number.isNaN(ms) ? 0 : ms,
  };
}

const COLUMNS = 'id, entity, action, origin, label, created_at';

interface AuditCursor {
  createdAt: string;
  id: string;
}

function pageCursor(row: AuditTimelineRow): AuditCursor {
  // A view usa timestamptz não nulo e concatena um prefixo fixo ao ID inteiro.
  // Preserva microssegundos e limita os valores usados na sintaxe crua do PostgREST.
  const timestamp = row.created_at;
  if (!timestamp || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,6})?(?:Z|[+-]\d{2}:\d{2})$/.test(timestamp)
      || !/^(?:tx|acc|plan|purge)-\d+$/.test(row.id)) {
    throw new Error('Invalid audit timeline cursor');
  }
  return { createdAt: timestamp, id: row.id };
}

async function fetchPage(uid: string, cursor: AuditCursor | null, signal: AbortSignal) {
  let query = getSupabase()
    .from('audit_timeline')
    .select(COLUMNS)
    .eq('user_id', uid)
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  if (cursor) {
    const { createdAt, id } = cursor;
    query = query.or(`created_at.lt."${createdAt}",and(created_at.eq."${createdAt}",id.lt.${id})`);
  }
  const { data, error } = await query.limit(AUDIT_TIMELINE_PAGE_SIZE + 1).abortSignal(signal);
  if (error) throw error;
  const batch = (data ?? []) as AuditTimelineRow[];
  const rows = batch.slice(0, AUDIT_TIMELINE_PAGE_SIZE);
  const last = rows[rows.length - 1];
  const next = last && batch.length > rows.length ? pageCursor(last) : null;
  return { rows, next };
}

export function useAuditLogsSupabase(uid: string): UseAuditLogsReturn {
  const [logs, setLogs] = useState<AuditView[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [hasMoreLogs, setHasMoreLogs] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);

  const loadedRef = useRef(0);
  const cursorRef = useRef<AuditCursor | null>(null);
  const requestRef = useRef<AbortController | null>(null);

  /** Ao voltar à aba, atualiza pelo menos a extensão já aberta, em páginas limitadas. */
  const reload = useCallback(async () => {
    requestRef.current?.abort();
    const controller = new AbortController();
    requestRef.current = controller;
    const targetSize = Math.max(loadedRef.current, AUDIT_TIMELINE_PAGE_SIZE);
    setIsLoadingMore(loadedRef.current > 0);
    try {
      let cursor: AuditCursor | null = null;
      const rows: AuditTimelineRow[] = [];
      do {
        const page: Awaited<ReturnType<typeof fetchPage>> = await fetchPage(uid, cursor, controller.signal);
        if (requestRef.current !== controller) return;
        rows.push(...page.rows);
        cursor = page.next;
      } while (cursor && rows.length < targetSize);

      loadedRef.current = rows.length;
      cursorRef.current = cursor;
      setLogs(rows.map(mapAuditTimelineRow));
      setHasMoreLogs(cursor !== null);
      setError(null);
    } catch (err) {
      if (requestRef.current !== controller) return;
      logSanitizedFirebaseError('audit_logs_load', err);
      setError('Não foi possível carregar o histórico.');
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setLoading(false);
        setIsLoadingMore(false);
      }
    }
  }, [uid]);

  useEffect(() => {
    loadedRef.current = 0;
    cursorRef.current = null;
    setLogs([]);
    setHasMoreLogs(false);
    setIsLoadingMore(false);
    setError(null);
    setLoading(Boolean(uid));
    if (!uid) return;
    void reload();
    const stop = reloadWhenVisible(() => { void reload(); });
    return () => {
      stop();
      const pending = requestRef.current;
      requestRef.current = null;
      pending?.abort();
    };
  }, [uid, reload]);

  const loadMoreLogs = useCallback(async (): Promise<void> => {
    const cursor = cursorRef.current;
    if (!uid || requestRef.current || !cursor) return;
    const controller = new AbortController();
    requestRef.current = controller;
    setIsLoadingMore(true);
    try {
      const { rows, next } = await fetchPage(uid, cursor, controller.signal);
      if (requestRef.current !== controller) return;
      loadedRef.current += rows.length;
      cursorRef.current = next;
      setLogs((prev) => [...prev, ...rows.map(mapAuditTimelineRow)]);
      setHasMoreLogs(next !== null);
      setError(null);
    } catch (err) {
      if (requestRef.current !== controller) return;
      logSanitizedFirebaseError('audit_logs_load_more', err);
      setError('Não foi possível carregar mais histórico.');
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
        setIsLoadingMore(false);
      }
    }
  }, [uid]);

  return { logs, loading, error, hasMoreLogs, isLoadingMore, loadMoreLogs };
}
