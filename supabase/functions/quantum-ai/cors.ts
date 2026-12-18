// supabase/functions/quantum-ai/cors.ts
// Quem pode chamar a função a partir do navegador (CORS). Auditoria de 17/12/2026,
// item baixo: antes era '*' (qualquer site). A função já exige o login do usuário
// (JWT), então isto é uma camada a mais: um site estranho não consegue nem ler a
// resposta pelo navegador.
//
// Liberados:
//  * o domínio oficial do app;
//  * as prévias da Vercel do próprio projeto (nome termina no time do projeto);
//  * localhost / 127.0.0.1 em qualquer porta (desenvolvimento);
//  * domínios extras no secret ALLOWED_ORIGINS (lista separada por vírgula),
//    para quando o app ganhar um domínio próprio.
// Puro (sem Deno) para o Vitest do app também testar.

export const PRODUCTION_ORIGINS: readonly string[] = ['https://quantum-finance-pi.vercel.app'];

const VERCEL_PREVIEW_RE = /^https:\/\/quantum-finance-[a-z0-9-]+-weliton-soares-pinheiros-projects\.vercel\.app$/;
const LOCAL_DEV_RE = /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d{1,5})?$/;

const BASE_HEADERS: Readonly<Record<string, string>> = {
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '600',
  Vary: 'Origin',
};

/** Lê o secret ALLOWED_ORIGINS ("https://a.com, https://b.com"). */
export function parseExtraOrigins(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(',')
    .map(s => s.trim().replace(/\/+$/, ''))
    .filter(s => /^https:\/\/[a-z0-9.-]+(?::\d{1,5})?$/i.test(s));
}

export function isAllowedOrigin(origin: string | null | undefined, extra: readonly string[] = []): boolean {
  if (!origin) return false;
  if (PRODUCTION_ORIGINS.includes(origin)) return true;
  if (extra.includes(origin)) return true;
  return VERCEL_PREVIEW_RE.test(origin) || LOCAL_DEV_RE.test(origin);
}

/**
 * Cabeçalhos CORS para a resposta. Origem liberada: ela volta em
 * Access-Control-Allow-Origin. Origem estranha (ou ausente): o cabeçalho não
 * vai, e o navegador bloqueia a leitura da resposta.
 */
export function corsHeadersFor(origin: string | null | undefined, extra: readonly string[] = []): Record<string, string> {
  const headers: Record<string, string> = { ...BASE_HEADERS };
  if (origin && isAllowedOrigin(origin, extra)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}
