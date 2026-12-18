// supabase/functions/quantum-ai/providerRetry.ts
// Novas tentativas quando o provedor de IA gratuito está ocupado.
//
// 18/12/2026: o modelo gratuito do Gemini respondeu 503 ("sobrecarregado") e a
// função devolvia 500 "Falha no núcleo de IA" na primeira recusa. Agora:
//  * só erros passageiros (429, 500, 502, 503, 504, tempo esgotado) ganham nova
//    tentativa; erro de pedido (400, 401, 403, 404) falha na hora;
//  * no máximo 3 tentativas, com espera de 1 s e 2,5 s entre elas;
//  * tudo cabe num prazo total (budgetMs), menor que o tempo que o app espera,
//    para a resposta chegar antes de o app desistir;
//  * a 2ª tentativa usa o modelo reserva (também gratuito), porque a sobrecarga
//    costuma ser de um modelo só.
//
// 18/12/2026 (manhã): o Gemini levou mais de 45 s e a 1ª tentativa gastou o
// prazo inteiro, sem sobrar tempo para o modelo reserva. Agora cada tentativa
// tem um teto (attemptCapMs), e o reserva sempre ganha a vez.
// Puro (sem Deno) para o Vitest do app também testar.

export const RETRY_DELAYS_MS: readonly number[] = [1_000, 2_500];
/** Abaixo disso não vale começar outra tentativa: não daria tempo de responder. */
export const MIN_ATTEMPT_MS = 5_000;
/** Prazo total do chat e do relatório (o app espera 60 s). */
export const CHAT_BUDGET_MS = 45_000;
/** Prazo total da categorização e da classificação (o app espera 30 s). */
export const BATCH_BUDGET_MS = 22_000;
/** Teto de cada tentativa do chat: deixa ~20 s para o modelo reserva. */
export const CHAT_ATTEMPT_CAP_MS = 24_000;
/** Teto de cada tentativa da categorização e da classificação. */
export const BATCH_ATTEMPT_CAP_MS = 11_000;

/** Modelo reserva gratuito quando o principal está sobrecarregado. */
export const GEMINI_FALLBACK_MODEL = 'gemini-flash-lite-latest';

const TRANSIENT_HTTP_RE = /_http_(429|500|502|503|504)$/;

/** Erro passageiro do provedor: vale tentar de novo (e avisar "ocupado" se persistir). */
export function isTransientProviderError(e: unknown): boolean {
  if (!(e instanceof Error)) return false;
  if (e.name === 'TimeoutError') return true;
  if (e.message === 'fallback_unusable') return true;
  return TRANSIENT_HTTP_RE.test(e.message);
}

/** Modelo usado em cada tentativa: principal, reserva, principal. */
export function modelForAttempt(attempt: number, primary: string, fallback: string | null): string {
  return attempt === 1 && fallback && fallback !== primary ? fallback : primary;
}

export interface RetryOptions {
  budgetMs: number;
  /** Tempo máximo de uma tentativa (padrão: o prazo todo). */
  attemptCapMs?: number;
  delaysMs?: readonly number[];
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
}

/**
 * Roda `attempt(i, timeoutMs)` até dar certo, até um erro não passageiro, até
 * acabarem as tentativas ou até o prazo não comportar outra. Relança o último erro.
 */
export async function withProviderRetry<T>(
  attempt: (index: number, timeoutMs: number) => Promise<T>,
  { budgetMs, attemptCapMs = budgetMs, delaysMs = RETRY_DELAYS_MS, now = Date.now, sleep = ms => new Promise(r => setTimeout(r, ms)) }: RetryOptions,
): Promise<T> {
  const deadline = now() + budgetMs;
  const total = delaysMs.length + 1;
  let last: unknown = new Error('provider_no_attempt');
  for (let i = 0; i < total; i++) {
    const remaining = deadline - now();
    if (i > 0 && remaining < MIN_ATTEMPT_MS) break;
    try {
      return await attempt(i, Math.max(1_000, Math.min(remaining, attemptCapMs)));
    } catch (e) {
      last = e;
      if (!isTransientProviderError(e) || i === total - 1) break;
      const wait = delaysMs[i] ?? 0;
      if (deadline - now() - wait < MIN_ATTEMPT_MS) break;
      await sleep(wait);
    }
  }
  throw last;
}
