/**
 * Módulo que substitui TODO `firebase/*` no build Supabase
 * (VITE_AUTH_PROVIDER=supabase) — ver plugin `firebase-off-in-supabase-build`
 * em vite.config.ts. Tira o SDK do Firebase (~76 KB gzip) do carregamento.
 *
 * Qualquer nome importado resolve para `desligado` (via syntheticNamedExports):
 * existe, aceita `instanceof` e acesso a propriedades, mas FALHA ALTO se for
 * chamado ou instanciado — nenhum caminho Firebase deve rodar nesse build.
 */
const MENSAGEM = 'Firebase desligado neste build (VITE_AUTH_PROVIDER=supabase).';

export const desligado: unknown = new Proxy(function firebaseDesligado() { /* stub */ }, {
  get(_alvo, prop) {
    if (prop === Symbol.hasInstance) return () => false;
    if (prop === 'prototype') return {};
    if (prop === 'then' || typeof prop === 'symbol') return undefined;
    return desligado;
  },
  apply() { throw new Error(MENSAGEM); },
  construct() { throw new Error(MENSAGEM); },
});

export const __firebaseDesligado: Record<string, unknown> = new Proxy({}, {
  get: (_alvo, prop) => (prop === 'then' ? undefined : desligado),
});

export default desligado;
