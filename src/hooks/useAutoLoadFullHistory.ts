import { useEffect, useRef } from 'react';

/** Teto de páginas buscadas automaticamente por sessão (500 por página ⇒ ~30 mil lançamentos). */
export const AUTO_LOAD_MAX_PAGES = 60;

/** Esperas entre as novas tentativas depois de uma falha; acabaram, espera a conexão voltar ou o botão. */
export const AUTO_LOAD_RETRY_MS = [2_000, 10_000, 30_000];

export interface AutoLoadFullHistoryParams {
  /** Usuário atual — a contagem recomeça quando ele muda. */
  uid: string;
  /** Só carrega quando a primeira página chegou e não há busca/filtro no servidor. */
  enabled: boolean;
  hasMore: boolean;
  isLoadingMore: boolean;
  /** Falhas seguidas ao buscar a página: com alguma, espera antes de pedir de novo. */
  failures: number;
  loadMore: () => Promise<void>;
  maxPages?: number;
}

/**
 * Carrega sozinho as páginas restantes do histórico de movimentações.
 *
 * Sem isso, quem tem mais de uma página (500 lançamentos) ficava com o histórico
 * "parcial" até clicar em "Carregar mais movimentações", e tudo que exige histórico
 * completo — chat da IA, Briefing de Hoje, projeção de caixa e orçamentos — ficava
 * pausado. Página que falha é pedida de novo com esperas crescentes e, sem sucesso, a
 * carga para até a conexão voltar ou a pessoa tocar em carregar mais.
 */
export function useAutoLoadFullHistory({
  uid, enabled, hasMore, isLoadingMore, failures, loadMore, maxPages = AUTO_LOAD_MAX_PAGES,
}: AutoLoadFullHistoryParams): void {
  const attemptsRef = useRef(0);
  /** Falhas de antes de a conexão voltar, que não contam mais. */
  const forgivenRef = useRef(0);
  const uidRef = useRef(uid);

  if (uidRef.current !== uid) {
    uidRef.current = uid;
    attemptsRef.current = 0;
    forgivenRef.current = 0;
  }

  useEffect(() => {
    if (!uid || !enabled || !hasMore || isLoadingMore) return;
    if (failures === 0) {
      forgivenRef.current = 0;
      if (attemptsRef.current >= maxPages) return;
      attemptsRef.current += 1;
      void loadMore();
      return;
    }
    const onOnline = () => { forgivenRef.current = failures; void loadMore(); };
    window.addEventListener('online', onOnline);
    const wait = AUTO_LOAD_RETRY_MS[failures - forgivenRef.current - 1];
    const timer = wait === undefined ? null
      : setTimeout(() => { void loadMore(); }, wait);
    return () => {
      window.removeEventListener('online', onOnline);
      if (timer !== null) clearTimeout(timer);
    };
  }, [uid, enabled, hasMore, isLoadingMore, failures, loadMore, maxPages]);
}

/** Chave de sessionStorage que pausa a carga automática — só vale no build de teste (E2E). */
export const E2E_NO_AUTO_LOAD_KEY = 'qf:e2e:no-auto-load-history';

/**
 * Permite ao E2E observar o estado "histórico parcial" (avisos e pausas). Em produção
 * VITE_E2E nunca é definida, então esta função sempre devolve false.
 */
export function isAutoLoadPausedForE2E(): boolean {
  if (import.meta.env.VITE_E2E !== 'true') return false;
  try {
    return window.sessionStorage.getItem(E2E_NO_AUTO_LOAD_KEY) === '1';
  } catch {
    return false;
  }
}
