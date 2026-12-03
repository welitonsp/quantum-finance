/**
 * fetch do cliente Supabase com tempo limite e uma nova tentativa em leitura.
 *
 * Sem isto, numa rede móvel ruim a requisição fica pendurada para sempre e a
 * tela fica em "carregando" sem fim. Regras:
 * - REST/Auth/Storage: aborta em 20 s; funções de borda (IA): 60 s.
 * - GET/HEAD que falham por rede (não por resposta HTTP) tentam de novo uma
 *   vez, após 600 ms. Escritas nunca são repetidas aqui (evita duplicar).
 * - Respeita o AbortSignal de quem chamou.
 */

export const DEFAULT_TIMEOUT_MS = 20_000;
export const FUNCTIONS_TIMEOUT_MS = 60_000;
const RETRY_DELAY_MS = 600;

export class SupabaseTimeoutError extends Error {
  constructor(timeoutMs: number) {
    super(`Tempo esgotado após ${Math.round(timeoutMs / 1000)} s sem resposta do servidor.`);
    this.name = 'SupabaseTimeoutError';
  }
}

function urlOf(input: RequestInfo | URL): string {
  if (typeof input === 'string') return input;
  if (input instanceof URL) return input.href;
  return input.url;
}

function methodOf(input: RequestInfo | URL, init?: RequestInit): string {
  if (init?.method) return init.method.toUpperCase();
  if (typeof input === 'object' && 'method' in input && input.method) return input.method.toUpperCase();
  return 'GET';
}

export function timeoutFor(url: string): number {
  return url.includes('/functions/v1/') ? FUNCTIONS_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

async function fetchOnce(
  baseFetch: typeof fetch,
  input: RequestInfo | URL,
  init: RequestInit | undefined,
  timeoutMs: number,
): Promise<Response> {
  const controller = new AbortController();
  const outer = init?.signal;
  let timedOut = false;
  const onOuterAbort = () => controller.abort(outer?.reason);
  if (outer) {
    if (outer.aborted) controller.abort(outer.reason);
    else outer.addEventListener('abort', onOuterAbort, { once: true });
  }
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    return await baseFetch(input, { ...init, signal: controller.signal });
  } catch (err) {
    if (timedOut) throw new SupabaseTimeoutError(timeoutMs);
    throw err;
  } finally {
    clearTimeout(timer);
    outer?.removeEventListener('abort', onOuterAbort);
  }
}

export function createResilientFetch(
  baseFetch: typeof fetch = (...args) => fetch(...args),
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): typeof fetch {
  return async (input, init) => {
    const url = urlOf(input);
    const timeoutMs = timeoutFor(url);
    const method = methodOf(input, init);
    const canRetry = method === 'GET' || method === 'HEAD';
    try {
      return await fetchOnce(baseFetch, input, init, timeoutMs);
    } catch (err) {
      const callerAborted = init?.signal?.aborted === true;
      if (!canRetry || callerAborted) throw err;
      await sleep(RETRY_DELAY_MS);
      return fetchOnce(baseFetch, input, init, timeoutMs);
    }
  };
}
