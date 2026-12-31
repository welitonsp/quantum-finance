/**
 * Recuperação de "arquivo do app não encontrado" depois de um deploy.
 *
 * Cada deploy na Vercel troca os nomes (hash) dos arquivos JS. Uma aba aberta
 * antes do deploy ainda roda o index antigo; ao abrir um módulo carregado sob
 * demanda, ela pede um arquivo que não existe mais e o import falha. A saída é
 * recarregar a página (que busca o index novo) — uma vez só, para não entrar em
 * loop se o problema for outro (ex.: sem rede).
 */

const RELOAD_KEY = 'qf_chunk_reload_at';
/** Janela em que não recarregamos de novo (evita loop). */
const RELOAD_GUARD_MS = 30_000;

const CHUNK_ERROR_PATTERNS = [
  /Failed to fetch dynamically imported module/i,
  /error loading dynamically imported module/i,
  /Importing a module script failed/i,
  /Unable to preload CSS/i,
  /Loading (CSS )?chunk [\w-]+ failed/i,
  /'text\/html' is not a valid JavaScript MIME type/i,
];

export function isChunkLoadError(error: unknown): boolean {
  if (!error) return false;
  const name = (error as { name?: unknown }).name;
  if (name === 'ChunkLoadError') return true;
  const message = String((error as { message?: unknown }).message ?? error);
  return CHUNK_ERROR_PATTERNS.some((re) => re.test(message));
}

function readLastReload(storage: Storage): number {
  const raw = Number(storage.getItem(RELOAD_KEY));
  return Number.isFinite(raw) ? raw : 0;
}

/**
 * Recarrega a página se não recarregou por este motivo nos últimos 30 s.
 * Devolve true quando pediu o reload.
 */
export function reloadOnceForChunkError(
  win: Pick<Window, 'location' | 'sessionStorage'> = window,
  now: number = Date.now(),
): boolean {
  try {
    if (now - readLastReload(win.sessionStorage) < RELOAD_GUARD_MS) return false;
    win.sessionStorage.setItem(RELOAD_KEY, String(now));
  } catch {
    // sessionStorage indisponível (modo privado antigo): recarrega mesmo assim,
    // o próprio reload limpa o estado da página.
  }
  win.location.reload();
  return true;
}

/** Liga a recuperação automática para falhas de preload do Vite. */
export function installChunkReloadHandler(win: Window = window): void {
  win.addEventListener('vite:preloadError', (event) => {
    if (reloadOnceForChunkError(win)) event.preventDefault();
  });
}

/** Logo depois de abrir, a pessoa ainda não digitou nada: pode recarregar direto. */
const FRESH_PAGE_MS = 15_000;
const UPDATE_CHECK_MS = 30 * 60_000;

/**
 * Versão nova publicada: o service worker novo assume a página (skipWaiting +
 * clientsClaim), mas a aba continua com o JS antigo até recarregar. Quando o
 * controlador TROCA (já havia um antes), recarrega uma vez se a página acabou
 * de abrir; com a pessoa usando o app, só avisa por `onReady`, para não apagar
 * um formulário pela metade. Na primeira instalação (sem controlador) não faz nada.
 */
export function installServiceWorkerUpdateReload(
  onReady: (reload: () => void) => void,
  win: Pick<Window, 'location' | 'sessionStorage'> & { navigator: Pick<Navigator, 'serviceWorker'> } = window,
  now: () => number = Date.now,
): void {
  const sw = win.navigator.serviceWorker as ServiceWorkerContainer | undefined;
  if (!sw || !sw.controller) return;
  const openedAt = now();
  sw.addEventListener('controllerchange', () => {
    if (now() - openedAt < FRESH_PAGE_MS) reloadOnceForChunkError(win);
    else onReady(() => win.location.reload());
  });
}

/**
 * O navegador só procura versão nova quando a página é aberta. Uma janela que
 * fica aberta (app instalado no Windows ou no celular) ficava na antiga: aqui a
 * procura acontece ao voltar para o app e a cada 30 minutos.
 */
export function installUpdateCheck(doc: Document = document, sw: ServiceWorkerContainer | undefined = navigator.serviceWorker): void {
  if (!sw) return;
  const check = () => {
    if (doc.visibilityState !== 'visible') return;
    void sw.getRegistration().then(registration => registration?.update()).catch(() => undefined);
  };
  doc.addEventListener('visibilitychange', check);
  // No computador, trocar de janela não muda a visibilidade: só o foco avisa a volta.
  doc.defaultView?.addEventListener('focus', check);
  setInterval(check, UPDATE_CHECK_MS);
}
