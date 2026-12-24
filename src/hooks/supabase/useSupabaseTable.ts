// Leitura genérica de uma tabela do Supabase com recarga em tempo real.
// RLS garante que só as linhas do usuário logado voltam; o filtro do canal
// apenas evita eventos de outras linhas.
import { useState, useEffect, useCallback, useRef } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { subscribeSharedChannel } from '../../shared/api/supabase/sharedChannel';
import { logSanitizedFirebaseError, type FirebaseErrorOperation } from '../../shared/lib/firebaseErrorHandling';

export interface SupabaseTableOptions<TRow, T> {
  table: string;
  columns: string;
  orderBy: string;
  ascending?: boolean;
  /** Teto de linhas (as mais recentes pela ordem); sem teto quando ausente. */
  limit?: number;
  verifyFullCount?: boolean;
  map: (row: TRow) => T;
  loadOp: FirebaseErrorOperation;
}

export interface SupabaseTableState<T> {
  items: T[];
  loading: boolean;
  readyForEstimates: boolean;
  /** Falha da última leitura (null quando a leitura funcionou). */
  error: Error | null;
  refresh: () => Promise<void>;
  /**
   * Depois de gravar: recarrega esta tela e todas as outras abertas nesta aba que
   * leem a mesma tabela do mesmo usuário, sem depender do tempo real do servidor.
   */
  refreshEverywhere: () => Promise<void>;
}

type Loaded<T> = { uid: string; items: T[] };

/** Linhas por resposta do PostgREST (db-max-rows padrão do Supabase). */
export const SERVER_MAX_ROWS = 1000;

export function useSupabaseTable<TRow, T>(
  uid: string,
  { table, columns, orderBy, ascending = true, limit, verifyFullCount = false, map, loadOp }: SupabaseTableOptions<TRow, T>,
): SupabaseTableState<T> {
  // Os itens guardam de qual usuário vieram: na troca de usuário, nada do
  // anterior é exposto, nem no primeiro render antes do efeito limpar.
  const [loaded, setLoaded]   = useState<Loaded<T>>({ uid: '', items: [] });
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState<Error | null>(null);
  const [readyUid, setReadyUid] = useState<string | null>(null);
  const uidRef = useRef(uid);
  uidRef.current = uid;

  // Só a resposta da consulta mais recente vale (troca de usuário/ordem de chegada).
  const latestRequest = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const request = ++latestRequest.current;
    const requestUid = uidRef.current;
    if (verifyFullCount) setReadyUid(null);
    const key = [requestUid, table, columns, orderBy, ascending ? 'asc' : 'desc', limit ?? '', verifyFullCount].join('|');
    const { data, error, count } = await sharedRead(key, async () => {
      const query = getSupabase().from(table);
      const selected = verifyFullCount ? query.select(columns, { count: 'exact' }) : query.select(columns);
      const ordered = selected.order(orderBy, { ascending });
      const first: ReadResult = await (limit === undefined ? ordered : ordered.limit(limit));
      // GE01: o servidor devolve no máximo SERVER_MAX_ROWS por resposta. Com mais
      // linhas, a contagem nunca bateria e as estimativas ficariam pausadas para
      // sempre. Relê tudo em blocos com ordem estável (id desempata).
      if (!verifyFullCount || limit !== undefined || first.error || typeof first.count !== 'number'
        || !Array.isArray(first.data) || first.data.length < SERVER_MAX_ROWS || first.data.length >= first.count) {
        return first;
      }
      const rows: unknown[] = [];
      for (let from = 0; from < first.count; from += SERVER_MAX_ROWS) {
        const page: ReadResult = await getSupabase().from(table).select(columns, { count: 'exact' })
          .order(orderBy, { ascending }).order('id', { ascending: true })
          .range(from, from + SERVER_MAX_ROWS - 1);
        if (page.error) return { data: null, error: page.error, count: null };
        // Mudou durante a leitura: devolve sem contagem, explicitamente não confirmável.
        // A contagem nova pode coincidir com o que já foi lido (linha lida apagada) e
        // confirmaria dados velhos; o canal de tempo real dispara uma nova leitura.
        if (page.count !== first.count) return { data: rows, error: null, count: null };
        const chunk = Array.isArray(page.data) ? page.data : [];
        rows.push(...chunk);
        if (chunk.length < SERVER_MAX_ROWS) break;
      }
      return { data: rows, error: null, count: first.count };
    });
    if (request !== latestRequest.current) return;
    if (error) {
      logSanitizedFirebaseError(loadOp, error);
      setError(new Error('Não foi possível carregar os dados.'));
      return;
    }
    setError(null);
    setLoaded({ uid: requestUid, items: ((data ?? []) as TRow[]).map(map) });
    if (verifyFullCount && requestUid && requestUid === uidRef.current && Array.isArray(data) && data.length === count) {
      const ids = data.map(row => row?.id);
      if (ids.every(id => typeof id === 'string' && id.length > 0) && new Set(ids).size === count) {
        setReadyUid(requestUid);
      }
    }
  }, [table, columns, orderBy, ascending, limit, verifyFullCount, map, loadOp]);

  useEffect(() => {
    if (!uid) { latestRequest.current += 1; setReadyUid(null); setLoaded({ uid: '', items: [] }); setError(null); setLoading(false); return; }
    let active = true;
    setLoaded({ uid, items: [] });
    setError(null);
    setLoading(true);
    void refresh().finally(() => { if (active) setLoading(false); });

    // Canal compartilhado: várias telas com este hook ao mesmo tempo não quebram o app.
    // Recarrega quando o canal entra: cobre mudanças entre a consulta inicial e a assinatura.
    const leaveChannel = subscribeSharedChannel(
      tableChannelName(table, uid),
      [{ table: table, filter: `user_id=eq.${uid}` }],
      () => { void refresh(); },
      () => { void refresh(); },
    );

    const stopVisible = reloadWhenVisible(() => { void refresh(); });
    const stopLocal = listenLocalChanges(tableChannelName(table, uid), () => { void refresh(); });

    return () => {
      active = false;
      stopLocal();
      stopVisible();
      leaveChannel();
    };
  }, [uid, table, refresh]);

  const refreshEverywhere = useCallback(async (): Promise<void> => {
    notifyLocalChange(tableChannelName(table, uidRef.current));
    await refresh();
  }, [table, refresh]);

  const current = loaded.uid === uid;
  return {
    items: (current ? loaded.items : EMPTY) as T[],
    // troca de usuário ainda não processada pelo efeito conta como carregando
    loading: loading || (!!uid && !current),
    readyForEstimates: !!uid && readyUid === uid,
    error,
    refresh,
    refreshEverywhere,
  };
}

const EMPTY: never[] = [];

/** Nome do canal compartilhado de uma tabela do usuário (o mesmo em todas as telas). */
export function tableChannelName(table: string, uid: string): string {
  return `${table}:${uid}`;
}

interface ReadResult { data: unknown; error: unknown; count?: number | null }

const pendingReads = new Map<string, Promise<ReadResult>>();

/**
 * Junta leituras idênticas (mesmo usuário, tabela, colunas, ordem e teto) pedidas
 * na MESMA tarefa do navegador. Várias telas com o mesmo hook montam juntas e o
 * canal compartilhado avisa todas de uma vez; sem isto, cada uma fazia sua própria
 * consulta (categorias saíam 4 vezes por abertura).
 *
 * Só é compartilhada a leitura criada na tarefa atual: a requisição HTTP sai depois
 * dela, então reflete tudo o que motivou cada pedido (montagem, canal, gravação).
 * Pedidos em tarefas seguintes fazem nova consulta, mesmo com a anterior pendente.
 */
export function sharedRead(key: string, run: () => PromiseLike<ReadResult>): Promise<ReadResult> {
  const pending = pendingReads.get(key);
  if (pending) return pending;
  const release = () => { if (pendingReads.get(key) === promise) pendingReads.delete(key); };
  const promise: Promise<ReadResult> = (async () => {
    const { data, error, count } = await run();
    return count === undefined ? { data, error } : { data, error, count };
  })();
  pendingReads.set(key, promise);
  setTimeout(release, 0);
  void promise.then(release, release);
  return promise;
}

/**
 * O Realtime do Supabase não filtra eventos DELETE (nem aplica RLS a eles), então
 * um canal filtrado por user_id não recebe a exclusão feita em outra aba ou
 * aparelho — e escutar DELETE sem filtro exporia ids de outros usuários.
 * Em vez disso, recarregamos quando a aba volta a ficar visível. Exclusões
 * feitas nesta aba já recarregam logo após gravar. Devolve a função de limpeza.
 */
export function reloadWhenVisible(reload: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const onVisible = () => { if (document.visibilityState === 'visible') reload(); };
  document.addEventListener('visibilitychange', onVisible);
  return () => document.removeEventListener('visibilitychange', onVisible);
}

const localListeners = new Map<string, Set<() => void>>();

/**
 * Aviso dentro da mesma aba. Cada tela tem sua própria cópia dos dados; o tempo
 * real do servidor nem sempre avisa as outras depois de uma gravação (em 17/12 uma
 * categoria criada em Configurações não chegou a Movimentações até recarregar a
 * página). Quem grava avisa aqui; as leituras pedidas juntas viram uma só (sharedRead).
 */
export function listenLocalChanges(name: string, onChange: () => void): () => void {
  let listeners = localListeners.get(name);
  if (!listeners) { listeners = new Set(); localListeners.set(name, listeners); }
  const own = () => onChange();
  listeners.add(own);
  return () => {
    const current = localListeners.get(name);
    if (!current) return;
    current.delete(own);
    if (current.size === 0) localListeners.delete(name);
  };
}

/** Faz todas as telas abertas que leem `name` (tabela:usuário) recarregarem. */
export function notifyLocalChange(name: string): void {
  localListeners.get(name)?.forEach((fn) => fn());
}

/** timestamptz ISO → epoch ms (o tipo legado aceita number). */
export function millisOrNull(iso: string | null | undefined): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : ms;
}
