// supabase/functions/quantum-ai/index.ts
// Função de borda (Deno) que substitui as Cloud Functions chatWithQuantumAI,
// generateAuditReport e categorizeTransactionsBatch.
//
// Segurança:
//  * o gateway do Supabase exige JWT válido (verify_jwt padrão); aqui o cliente
//    do banco usa o MESMO JWT do usuário, então auth.uid() é o dele e a RLS vale;
//  * consume_ai_call() barra sem consentimento de IA (fail-closed) e acima de 50/dia
//    ANTES de qualquer dado sair para o Gemini;
//  * as chaves (GEMINI_API_KEY ou OPENROUTER_API_KEY) ficam só nos secrets da
//    função, nunca no app. Gemini tem prioridade; sem ela, usa o OpenRouter
//    (modelo em OPENROUTER_MODEL, padrão um modelo gratuito); o modelo do Gemini
//    pode ser trocado pelo secret GEMINI_MODEL;
//  * provedor ocupado (503/429/tempo esgotado): até 3 tentativas dentro do prazo,
//    a 2ª no modelo reserva gratuito (providerRetry.ts); se continuar ocupado,
//    devolve 'unavailable' com reason 'provider_busy' em vez de falha interna;
//  * CORS só para o domínio do app, prévias do projeto e localhost (cors.ts);
//  * logs só com operação e código; nada do usuário (sem prompt, valor ou id).
import { createClient } from 'npm:@supabase/supabase-js@2.120.1';
import {
  GEMINI_MODEL,
  SYSTEM_PERSONA,
  buildAuditPrompt,
  buildCategorizePrompt,
  buildChatPrompt,
  parseAiRequest,
  parseCategorizeResponse,
  todayInSaoPaulo,
} from './prompt.ts';

import { corsHeadersFor, parseExtraOrigins } from './cors.ts';
import { classifyGateError } from './gateError.ts';
import { readJsonBody } from './requestBody.ts';
import { buildProductAiPrompt, parseProductAiResponse } from './productPrompt.ts';
import {
  BATCH_ATTEMPT_CAP_MS,
  BATCH_BUDGET_MS,
  CHAT_ATTEMPT_CAP_MS,
  CHAT_BUDGET_MS,
  GEMINI_FALLBACK_MODEL,
  isTransientProviderError,
  modelForAttempt,
  withProviderRetry,
} from './providerRetry.ts';


type CallOpts = { jsonMode?: boolean; systemInstruction?: string };

type ErrorCode =
  | 'invalid-argument' | 'unauthenticated' | 'permission-denied'
  | 'resource-exhausted' | 'unavailable' | 'internal';

const STATUS: Record<ErrorCode, number> = {
  'invalid-argument': 400,
  unauthenticated: 401,
  'permission-denied': 403,
  'resource-exhausted': 429,
  unavailable: 503,
  internal: 500,
};

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function fail(code: ErrorCode, message: string, reason?: string): Response {
  return json({ error: { code, message, ...(reason ? { reason } : {}) } }, STATUS[code]);
}

const PROVIDER_BUSY_MESSAGE =
  'A IA gratuita do Google está sobrecarregada agora. Tente de novo em alguns minutos.';

function logError(op: string, code: string): void {
  console.error('[quantum-ai]', JSON.stringify({ op, code }));
}

async function callGemini(
  apiKey: string,
  model: string,
  prompt: string,
  opts: CallOpts,
  timeoutMs: number,
): Promise<string> {
  // Sem a etapa de "raciocínio" do modelo: com ela o Gemini gratuito passava de
  // 45 s numa pergunta do chat. Se o modelo recusar a opção (400), repete sem ela.
  const signal = AbortSignal.timeout(timeoutMs);
  const send = (noThinking: boolean) => fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
      signal,
      body: JSON.stringify({
        ...(opts.systemInstruction ? { systemInstruction: { parts: [{ text: opts.systemInstruction }] } } : {}),
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          ...(opts.jsonMode
            ? { temperature: 0.1, responseMimeType: 'application/json' }
            : { temperature: 0.7 }),
          ...(noThinking ? { thinkingConfig: { thinkingBudget: 0 } } : {}),
        },
      }),
    },
  );
  let res = await send(true);
  if (res.status === 400) {
    await res.body?.cancel();
    res = await send(false);
  }
  if (!res.ok) throw new Error(`gemini_http_${res.status}`);
  const data = await res.json() as {
    candidates?: { content?: { parts?: { text?: string }[] } }[];
  };
  const text = (data.candidates?.[0]?.content?.parts ?? []).map(p => p.text ?? '').join('');
  if (!text.trim()) throw new Error('gemini_empty');
  return text;
}

const OPENROUTER_DEFAULT_MODEL = 'deepseek/deepseek-chat-v3-0324:free';

async function callOpenRouter(
  apiKey: string,
  model: string,
  prompt: string,
  opts: CallOpts,
  timeoutMs: number,
): Promise<string> {
  const messages = [
    ...(opts.systemInstruction ? [{ role: 'system', content: opts.systemInstruction }] : []),
    { role: 'user', content: prompt },
  ];
  const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    signal: AbortSignal.timeout(timeoutMs),
    body: JSON.stringify({ model, messages, temperature: opts.jsonMode ? 0.1 : 0.7 }),
  });
  if (!res.ok) throw new Error(`openrouter_http_${res.status}`);
  const data = await res.json() as { choices?: { message?: { content?: string } }[] };
  const text = data.choices?.[0]?.message?.content ?? '';
  if (!text.trim()) throw new Error('openrouter_empty');
  return text;
}

type AiCaller = (prompt: string, opts: CallOpts & { budgetMs: number; attemptCapMs: number }) => Promise<string>;

/**
 * Escolhe o provedor pelos secrets: Gemini primeiro, depois OpenRouter; null se nenhum.
 * Cada chamada tenta de novo quando o provedor está ocupado (providerRetry.ts).
 */
function pickProvider(): AiCaller | null {
  const gemini = Deno.env.get('GEMINI_API_KEY') ?? '';
  if (gemini) {
    const model = Deno.env.get('GEMINI_MODEL')?.trim() || GEMINI_MODEL;
    const fallback = Deno.env.get('GEMINI_FALLBACK_MODEL')?.trim() || GEMINI_FALLBACK_MODEL;
    return (prompt, { budgetMs, attemptCapMs, ...opts }) => withProviderRetry(async (i, timeoutMs) => {
      const current = modelForAttempt(i, model, fallback);
      try {
        return await callGemini(gemini, current, prompt, opts, timeoutMs);
      } catch (e) {
        // Reserva recusada (nome de modelo inválido etc.): volta ao principal.
        if (current !== model && e instanceof Error && /_http_(400|404)$/.test(e.message)) {
          throw new Error('fallback_unusable');
        }
        throw e;
      }
    }, { budgetMs, attemptCapMs });
  }
  const openrouter = Deno.env.get('OPENROUTER_API_KEY') ?? '';
  if (openrouter) {
    const model = Deno.env.get('OPENROUTER_MODEL') || OPENROUTER_DEFAULT_MODEL;
    return (prompt, { budgetMs, attemptCapMs, ...opts }) =>
      withProviderRetry((_i, timeoutMs) => callOpenRouter(openrouter, model, prompt, opts, timeoutMs), { budgetMs, attemptCapMs });
  }
  return null;
}

// CORS só para as origens do app (cors.ts); cada resposta recebe os cabeçalhos
// da origem que pediu.
Deno.serve(async (req: Request): Promise<Response> => {
  const cors = corsHeadersFor(req.headers.get('Origin'), parseExtraOrigins(Deno.env.get('ALLOWED_ORIGINS')));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const res = await handle(req);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});

async function handle(req: Request): Promise<Response> {
  if (req.method !== 'POST') return fail('invalid-argument', 'Método não suportado.');

  const authorization = req.headers.get('Authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) return fail('unauthenticated', 'Acesso negado.');

  const received = await readJsonBody(req);
  if (!received.ok) {
    return fail('invalid-argument', received.reason === 'too_large' ? 'Pedido grande demais.' : 'Pedido inválido.');
  }
  const parsed = parseAiRequest(received.body);
  if (!parsed.ok) return fail('invalid-argument', parsed.message);
  const request = parsed.request;

  if (request.op === 'categorize' && request.rows.length === 0) return json([]);
  // Opt-in de infraestrutura: antes de ativar, não consome quota nem chama IA.
  if (request.op === 'classify_products' && Deno.env.get('ENABLE_PRODUCT_AI') !== 'true') {
    return fail('unavailable', 'Classificação de produtos por IA ainda não foi ativada.');
  }

  const db = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_ANON_KEY') ?? '', {
    global: { headers: { Authorization: authorization } },
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Consentimento + limite diário (fail-closed): nada vai ao provedor de IA sem passar aqui.
  const gate = await db.rpc('consume_ai_call');
  if (gate.error) {
    const failure = classifyGateError(gate.error);
    if (failure.code === 'internal') logError(request.op, 'gate_failed');
    return fail(failure.code, failure.message, failure.reason);
  }

  const callAi = pickProvider();
  if (!callAi) {
    logError(request.op, 'missing_api_key');
    if (request.op === 'categorize') return json(request.rows.map(t => ({ id: t.id, category: 'Outros' })));
    return fail('unavailable', 'A IA ainda não foi configurada no servidor.');
  }

  const today = todayInSaoPaulo();
  try {
    switch (request.op) {
      case 'chat': {
        const reply = await callAi(buildChatPrompt(request.prompt, request.context, today), { systemInstruction: SYSTEM_PERSONA, budgetMs: CHAT_BUDGET_MS, attemptCapMs: CHAT_ATTEMPT_CAP_MS });
        return json({ reply });
      }
      case 'audit': {
        const reply = await callAi(buildAuditPrompt(request.context, today), { systemInstruction: SYSTEM_PERSONA, budgetMs: CHAT_BUDGET_MS, attemptCapMs: CHAT_ATTEMPT_CAP_MS });
        return json({ reply });
      }
      case 'classify_products': {
        const text = await callAi(buildProductAiPrompt(request.rows), { jsonMode: true, budgetMs: BATCH_BUDGET_MS, attemptCapMs: BATCH_ATTEMPT_CAP_MS });
        return json(parseProductAiResponse(text, request.rows));
      }
      case 'categorize': {
        const text = await callAi(buildCategorizePrompt(request.rows, request.userCategories), { jsonMode: true, budgetMs: BATCH_BUDGET_MS, attemptCapMs: BATCH_ATTEMPT_CAP_MS });
        return json(parseCategorizeResponse(text, request.rows, request.userCategories));
      }
    }
  } catch (e) {
    logError(request.op, request.op === 'classify_products' ? 'product_provider_failed' : e instanceof Error ? e.message.slice(0, 40) : 'unknown');
    // Categorização nunca quebra o fluxo: volta 'Outros' (igual à Cloud Function).
    if (request.op === 'categorize') return json(request.rows.map(t => ({ id: t.id, category: 'Outros' })));
    // Provedor gratuito ocupado mesmo após as novas tentativas: avisa isso, não "falha interna".
    if (request.op !== 'classify_products' && isTransientProviderError(e)) {
      return fail('unavailable', PROVIDER_BUSY_MESSAGE, 'provider_busy');
    }
    return fail('internal', request.op === 'audit' ? 'Falha no motor de auditoria.' : 'Falha no núcleo de IA.');
  }
}
