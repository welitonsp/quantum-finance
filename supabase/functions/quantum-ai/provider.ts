// Escolha do provedor de IA da função quantum-ai (puro, sem Deno: testado no vitest).
//
// Regra (auditoria de 17/12/2026): os lançamentos do usuário nunca vão para um
// modelo gratuito. Modelos gratuitos do OpenRouter podem guardar os pedidos e
// usá-los para treino. Por isso:
//  * Gemini continua com prioridade quando GEMINI_API_KEY existe;
//  * o OpenRouter só é usado com OPENROUTER_API_KEY E OPENROUTER_MODEL definidos
//    explicitamente; não há mais modelo padrão;
//  * um modelo gratuito (sufixo ":free" ou o roteador "openrouter/free") é
//    recusado: a função responde "indisponível" em vez de enviar dados;
//  * todo pedido ao OpenRouter pede só provedores que não guardam dados
//    (provider.data_collection = "deny").

export type EnvGet = (key: string) => string | undefined;

export type ProviderChoice =
  | { kind: 'gemini'; apiKey: string; model: string }
  | { kind: 'openrouter'; apiKey: string; model: string }
  | { kind: 'none'; reason: 'no_key' | 'openrouter_model_missing' | 'openrouter_free_model' };

/** true para modelos gratuitos do OpenRouter, que podem reter os pedidos. */
export function isFreeOpenRouterModel(model: string): boolean {
  const m = model.trim().toLowerCase();
  return m.endsWith(':free') || m === 'openrouter/free' || m.startsWith('openrouter/free:');
}

export function chooseProvider(get: EnvGet, geminiDefaultModel: string): ProviderChoice {
  const gemini = get('GEMINI_API_KEY')?.trim() ?? '';
  if (gemini) {
    return { kind: 'gemini', apiKey: gemini, model: get('GEMINI_MODEL')?.trim() || geminiDefaultModel };
  }
  const openrouter = get('OPENROUTER_API_KEY')?.trim() ?? '';
  if (!openrouter) return { kind: 'none', reason: 'no_key' };
  const model = get('OPENROUTER_MODEL')?.trim() ?? '';
  if (!model) return { kind: 'none', reason: 'openrouter_model_missing' };
  if (isFreeOpenRouterModel(model)) return { kind: 'none', reason: 'openrouter_free_model' };
  return { kind: 'openrouter', apiKey: openrouter, model };
}

export function buildOpenRouterBody(
  model: string,
  prompt: string,
  opts: { jsonMode?: boolean; systemInstruction?: string },
): Record<string, unknown> {
  if (isFreeOpenRouterModel(model)) throw new Error('openrouter_free_model');
  const messages = [
    ...(opts.systemInstruction ? [{ role: 'system', content: opts.systemInstruction }] : []),
    { role: 'user', content: prompt },
  ];
  return {
    model,
    messages,
    temperature: opts.jsonMode ? 0.1 : 0.7,
    // Só provedores que não guardam nem treinam com os dados do pedido.
    provider: { data_collection: 'deny' },
  };
}
