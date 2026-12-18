// AI01 — handler real da função quantum-ai com banco e provedor simulados.
// Prova: nada vai ao provedor sem consentimento, acima do limite, sem login ou
// com a barreira indisponível; consentimento revogado durante o uso corta a
// próxima chamada; consulta não grava nada além do contador de uso.
// Rodar: deno test --allow-env --allow-read --allow-net supabase/functions/quantum-ai/index_test.ts
import { deepStrictEqual as assertEquals } from 'node:assert/strict';

type Handler = (req: Request) => Promise<Response>;
let handler: Handler | null = null;
// Captura o handler sem abrir porta.
(Deno as unknown as { serve: (h: Handler) => void }).serve = (h: Handler) => { handler = h; };

const env: Record<string, string> = {
  SUPABASE_URL: 'https://projeto-ficticio.supabase.co',
  SUPABASE_ANON_KEY: 'anon-ficticia',
  GEMINI_API_KEY: 'chave-ficticia',
};
const realGet = Deno.env.get.bind(Deno.env);
Deno.env.get = (k: string) => (k in env ? env[k] : realGet(k));

type Gate = { status: number; body: unknown };
let gate: Gate = { status: 200, body: null };
let providerStatus = 200;
/** Respostas do provedor em ordem (uma por chamada); vazio = usa providerStatus. */
let providerSequence: number[] = [];
const providerModels: string[] = [];
/** Se cada pedido ao Gemini desligou o "raciocínio" do modelo. */
const providerNoThinking: boolean[] = [];
const outbound: string[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(env.SUPABASE_URL)) {
    outbound.push('db:' + new URL(url).pathname + ':' + (init?.method ?? 'GET'));
    return Promise.resolve(new Response(JSON.stringify(gate.body), { status: gate.status, headers: { 'Content-Type': 'application/json' } }));
  }
  if (url.includes('generativelanguage.googleapis.com') || url.includes('openrouter.ai')) {
    outbound.push('provider');
    const model = /models\/([^:]+):/.exec(url)?.[1];
    if (model) {
      providerModels.push(decodeURIComponent(model));
      const sent = JSON.parse(String(init?.body ?? '{}'));
      providerNoThinking.push(sent?.generationConfig?.thinkingConfig?.thinkingBudget === 0);
    }
    const status = providerSequence.length ? providerSequence.shift()! : providerStatus;
    if (status !== 200) return Promise.resolve(new Response('{}', { status }));
    const body = { candidates: [{ content: { parts: [{ text: 'Resposta fictícia.' }] } }] };
    return Promise.resolve(new Response(JSON.stringify(body), { status: 200 }));
  }
  return realFetch(input, init);
};

await import('./index.ts');

const call = (body: unknown, auth = 'Bearer jwt-ficticio') => handler!(new Request('https://f/quantum-ai', {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...(auth ? { Authorization: auth } : {}) },
  body: JSON.stringify(body),
}));
const chat = { op: 'chat', prompt: 'Quanto gastei?', context: {} };
const reset = (g: Gate, provider = 200, sequence: number[] = []) => {
  gate = g; providerStatus = provider; providerSequence = [...sequence];
  outbound.length = 0; providerModels.length = 0; providerNoThinking.length = 0;
};
const providerCalls = () => outbound.filter(o => o === 'provider').length;
const gateDenied = (code: string, details?: string) => ({ status: 403, body: { code, details: details ?? null, message: 'negado', hint: null } });

Deno.test('sem consentimento: 403 ai_consent_required e nenhum envio ao provedor', async () => {
  reset(gateDenied('42501', 'ai_consent_required'));
  const res = await call(chat);
  assertEquals(res.status, 403);
  assertEquals((await res.json()).error.reason, 'ai_consent_required');
  assertEquals(providerCalls(), 0);
});

Deno.test('limite diário: 429 e nenhum envio', async () => {
  reset({ status: 400, body: { code: 'QF429', details: null, message: 'limite', hint: null } });
  const res = await call(chat);
  assertEquals(res.status, 429);
  assertEquals(providerCalls(), 0);
});

Deno.test('sem MFA: 403 mfa_required e nenhum envio', async () => {
  reset(gateDenied('42501', 'mfa_required'));
  const res = await call(chat);
  assertEquals((await res.json()).error.reason, 'mfa_required');
  assertEquals(providerCalls(), 0);
});

Deno.test('sem login: 401 antes de consultar a barreira ou o provedor', async () => {
  reset({ status: 200, body: null });
  const res = await call(chat, '');
  await res.body?.cancel();
  assertEquals(res.status, 401);
  assertEquals(outbound, []);
});

Deno.test('sessão expirada na barreira (PGRST301): falha fechada, nenhum envio', async () => {
  reset({ status: 401, body: { code: 'PGRST301', details: null, message: 'JWT expired', hint: null } });
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 401);
  assertEquals(providerCalls(), 0);
});

Deno.test('barreira indisponível: falha fechada, nenhum envio', async () => {
  reset({ status: 503, body: { code: 'XX000', details: null, message: 'indisponível', hint: null } });
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 500);
  assertEquals(providerCalls(), 0);
});

Deno.test('consentimento revogado durante o uso: a próxima chamada não sai', async () => {
  reset({ status: 200, body: null });
  const ok = await call(chat);
  assertEquals((await ok.json()).reply, 'Resposta fictícia.');
  assertEquals(providerCalls(), 1);
  gate = gateDenied('42501', 'ai_consent_required');
  const denied = await call(chat);
  await denied.body?.cancel();
  assertEquals(denied.status, 403);
  assertEquals(providerCalls(), 1);
});

Deno.test('consulta não grava: única ida ao banco é a barreira de consumo', async () => {
  reset({ status: 200, body: null });
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(outbound.filter(o => o.startsWith('db:')), ['db:/rest/v1/rpc/consume_ai_call:POST']);
});

Deno.test('provedor ocupado o tempo todo: 3 tentativas, depois 503 provider_busy sem detalhe do provedor; categorização cai em Outros', async () => {
  reset({ status: 200, body: null }, 503);
  const res = await call(chat);
  const body = await res.json();
  assertEquals(res.status, 503);
  assertEquals(body.error.code, 'unavailable');
  assertEquals(body.error.reason, 'provider_busy');
  assertEquals(JSON.stringify(body).includes('gemini'), false);
  assertEquals(providerCalls(), 3);
  assertEquals(providerModels, ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-flash-latest']);
  reset({ status: 200, body: null }, 503);
  const cat = await call({ op: 'categorize', transactions: [{ id: 't1', description: 'Padaria fictícia', value_cents: 1000 }] });
  assertEquals(await cat.json(), [{ id: 't1', category: 'Outros' }]);
});

Deno.test('provedor ocupado uma vez: a 2ª tentativa (modelo reserva) responde', async () => {
  reset({ status: 200, body: null }, 200, [503]);
  const res = await call(chat);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).reply, 'Resposta fictícia.');
  assertEquals(providerModels, ['gemini-flash-latest', 'gemini-flash-lite-latest']);
});

Deno.test('limite do provedor (429) também ganha nova tentativa', async () => {
  reset({ status: 200, body: null }, 200, [429]);
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 200);
  assertEquals(providerCalls(), 2);
});

Deno.test('pedido recusado pelo provedor (400): repete só sem o ajuste de rapidez, depois falha interna', async () => {
  reset({ status: 200, body: null }, 400);
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 500);
  assertEquals(providerCalls(), 2);
  assertEquals(providerNoThinking, [true, false]);
});

Deno.test('pedido ao Gemini desliga o "raciocínio" do modelo (resposta mais rápida)', async () => {
  reset({ status: 200, body: null });
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 200);
  assertEquals(providerNoThinking, [true]);
});

Deno.test('modelo recusa o ajuste de rapidez (400): repete sem ele e responde', async () => {
  reset({ status: 200, body: null }, 200, [400]);
  const res = await call(chat);
  assertEquals(res.status, 200);
  assertEquals((await res.json()).reply, 'Resposta fictícia.');
  assertEquals(providerNoThinking, [true, false]);
  assertEquals(providerModels, ['gemini-flash-latest', 'gemini-flash-latest']);
});

Deno.test('modelo reserva inválido (404): volta ao principal na 3ª tentativa', async () => {
  reset({ status: 200, body: null }, 200, [503, 404]);
  const res = await call(chat);
  await res.body?.cancel();
  assertEquals(res.status, 200);
  assertEquals(providerModels, ['gemini-flash-latest', 'gemini-flash-lite-latest', 'gemini-flash-latest']);
});

// CORS (auditoria 17/12/2026): só o domínio do app, prévias do projeto e localhost.
const preflight = (origin: string) => handler!(new Request('https://f/quantum-ai', {
  method: 'OPTIONS', headers: { Origin: origin, 'Access-Control-Request-Method': 'POST' },
}));

Deno.test('CORS: domínio do app recebe permissão no preflight', async () => {
  const res = await preflight('https://quantum-finance-pi.vercel.app');
  await res.body?.cancel();
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), 'https://quantum-finance-pi.vercel.app');
  assertEquals(res.headers.get('Vary'), 'Origin');
});

Deno.test('CORS: site estranho não recebe permissão', async () => {
  const res = await preflight('https://site-estranho.example');
  await res.body?.cancel();
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), null);
});

Deno.test('CORS: resposta do POST leva a origem liberada, nunca "*"', async () => {
  reset({ status: 200, body: null });
  const res = await handler!(new Request('https://f/quantum-ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-ficticio', Origin: 'http://localhost:5173' },
    body: JSON.stringify(chat),
  }));
  await res.body?.cancel();
  assertEquals(res.headers.get('Access-Control-Allow-Origin'), 'http://localhost:5173');
  const evil = await handler!(new Request('https://f/quantum-ai', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer jwt-ficticio', Origin: 'https://site-estranho.example' },
    body: JSON.stringify(chat),
  }));
  await evil.body?.cancel();
  assertEquals(evil.headers.get('Access-Control-Allow-Origin'), null);
});
