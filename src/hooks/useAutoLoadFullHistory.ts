import { useEffect, useRef } from 'react';

/** Teto de páginas buscadas automaticamente por sessão (500 por página ⇒ ~10 mil lançamentos). */
export const AUTO_LOAD_MAX_PAGES = 20;

export interface AutoLoadFullHistoryParams {
  /** Usuário atual — a contagem recomeça quando ele muda. */
  uid: string;
  /** Só carrega quando a primeira página chegou e não há busca/filtro no servidor. */
  enabled: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  loadMore: () => Promise<void>;
  maxPages?: number;
}

/**
 * Carrega sozinho as páginas restantes do histórico de movimentações.
 *
 * Sem isso, quem tem mais de uma página (500 lançamentos) ficava com o histórico
 * "parcial" até clicar em "Carregar mais movimentações", e tudo que exige histórico
 * completo — chat da IA, Briefing de Hoje, projeção de caixa e orçamentos — ficava
 * pausado. O teto evita laço infinito se uma página falhar repetidamente.
 */
export function useAutoLoadFullHistory({
  uid, enabled, hasMore, isLoadingMore, loadMore, maxPages = AUTO_LOAD_MAX_PAGES,
}: AutoLoadFullHistoryParams): void {
  const attemptsRef = useRef(0);
  const uidRef = useRef(uid);

  if (uidRef.current !== uid) {
    uidRef.current = uid;
    attemptsRef.current = 0;
  }

  useEffect(() => {
    if (!uid || !enabled || !hasMore || isLoadingMore) return;
    if (attemptsRef.current >= maxPages) return;
    attemptsRef.current += 1;
    void loadMore();
  }, [uid, enabled, hasMore, isLoadingMore, loadMore, maxPages]);
}

/** Chave de sessionStorage que pausa a carga automática — só vale com o emulador (E2E). */
export const E2E_NO_AUTO_LOAD_KEY = 'qf:e2e:no-auto-load-history';

/**
 * Permite ao E2E observar o estado "histórico parcial" (avisos e pausas). Em produção
 * o emulador nunca está ligado, então esta função sempre devolve false.
 */
export function isAutoLoadPausedForE2E(): boolean {
  if (import.meta.env.VITE_USE_EMULATOR !== 'true') return false;
  try {
    return window.sessionStorage.getItem(E2E_NO_AUTO_LOAD_KEY) === '1';
  } catch {
    return false;
  }
}
