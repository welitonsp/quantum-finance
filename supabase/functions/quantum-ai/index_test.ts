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
const outbound: string[] = [];
const openRouterBodies: Record<string, unknown>[] = [];
const realFetch = globalThis.fetch;
globalThis.fetch = (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
  if (url.startsWith(env.SUPABASE_URL)) {
    outbound.push('db:' + new URL(url).pathname + ':' + (init?.method ?? 'GET'));
    return Promise.resolve(new Response(JSON.stringify(gate.body), { status: gate.status, headers: { 'Content-Type': 'application/json' } }));
  }
  if (url.includes('generativelanguage.googleapis.com') || url.includes('openrouter.ai')) {
    outbound.push('provider');
    if (url.includes('openrouter.ai')) {
      openRouterBodies.push(JSON.parse(String(init?.body ?? '{}')));
      const or = { choices: [{ message: { content: 'Resposta fictícia.' } }] };
      return Promise.resolve(new Response(JSON.stringify(or), { status: 200 }));
    }
    if (providerStatus !== 200) return Promise.resolve(new Response('{}', { status: providerStatus }));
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
const reset = (g: Gate, provider = 200) => { gate = g; providerStatus = provider; outbound.length = 0; };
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

Deno.test('provedor indisponível: erro genérico, sem detalhe do provedor; categorização cai em Outros', async () => {
  reset({ status: 200, body: null }, 503);
  const res = await call(chat);
  const body = await res.json();
  assertEquals(res.status, 500);
  assertEquals(JSON.stringify(body).includes('gemini'), false);
  reset({ status: 200, body: null }, 503);
  const cat = await call({ op: 'categorize', transactions: [{ id: 't1', description: 'Padaria fictícia', value_cents: 1000 }] });
  assertEquals(await cat.json(), [{ id: 't1', category: 'Outros' }]);
});

Deno.test('sem Gemini, OpenRouter com modelo gratuito: indisponível e nenhum envio', async () => {
  const saved = env.GEMINI_API_KEY;
  delete env.GEMINI_API_KEY;
  env.OPENROUTER_API_KEY = 'chave-ficticia-or';
  try {
    for (const model of ['', 'deepseek/deepseek-chat-v3-0324:free']) {
      if (model) env.OPENROUTER_MODEL = model; else delete env.OPENROUTER_MODEL;
      reset({ status: 200, body: null });
      const res = await call(chat);
      await res.body?.cancel();
      assertEquals(res.status, 503);
      assertEquals(providerCalls(), 0);
    }
  } finally {
    env.GEMINI_API_KEY = saved;
    delete env.OPENROUTER_API_KEY;
    delete env.OPENROUTER_MODEL;
  }
});

Deno.test('sem Gemini, OpenRouter com modelo pago: envia pedindo provedor sem retenção', async () => {
  const saved = env.GEMINI_API_KEY;
  delete env.GEMINI_API_KEY;
  env.OPENROUTER_API_KEY = 'chave-ficticia-or';
  env.OPENROUTER_MODEL = 'deepseek/deepseek-chat-v3-0324';
  openRouterBodies.length = 0;
  try {
    reset({ status: 200, body: null });
    const res = await call(chat);
    assertEquals((await res.json()).reply, 'Resposta fictícia.');
    assertEquals(providerCalls(), 1);
    assertEquals(openRouterBodies[0].model, 'deepseek/deepseek-chat-v3-0324');
    assertEquals(openRouterBodies[0].provider, { data_collection: 'deny' });
  } finally {
    env.GEMINI_API_KEY = saved;
    delete env.OPENROUTER_API_KEY;
    delete env.OPENROUTER_MODEL;
  }
});
