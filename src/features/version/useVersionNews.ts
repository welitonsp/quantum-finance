import { useCallback, useEffect, useState } from 'react';
import { safeStorageGet, safeStorageSet } from '../../app/safeStorage';

const SEEN_KEY = 'qf:versao:vista';
/** Gravada em todo aparelho que já abriu o app logado, desde antes do número da versão. */
const USED_BEFORE_KEY = 'quantum_sidebar_collapsed';

export interface VersionNews {
  /** Última versão vista neste aparelho; nula em quem já usava o app antes deste aviso. */
  since: string | null;
}

/**
 * Diz se o app mudou de versão desde a última vez que a pessoa viu as novidades
 * neste aparelho. Aparelho novo não recebe aviso: para ele nada mudou.
 */
export function useVersionNews(): { news: VersionNews | null; markSeen: () => void } {
  const [news, setNews] = useState<VersionNews | null>(() => {
    const seen = safeStorageGet<string | null>(SEEN_KEY, null);
    if (seen === __APP_VERSION__) return null;
    const usedBefore = seen !== null || safeStorageGet<unknown>(USED_BEFORE_KEY, null) !== null;
    return usedBefore ? { since: seen } : null;
  });

  // Aparelho novo: começa a contar daqui.
  useEffect(() => { if (!news) safeStorageSet(SEEN_KEY, __APP_VERSION__); }, [news]);

  const markSeen = useCallback(() => setNews(null), []);
  return { news, markSeen };
}
