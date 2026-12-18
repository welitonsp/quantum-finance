import { describe, expect, it } from 'vitest';
import {
  buildOpenRouterBody,
  chooseProvider,
  isFreeOpenRouterModel,
} from '../../supabase/functions/quantum-ai/provider';

const envOf = (vars: Record<string, string>) => (k: string) => vars[k];
const GEMINI_DEFAULT = 'gemini-padrao';

describe('Quantum AI — escolha do provedor sem modelo gratuito', () => {
  it('Gemini continua com prioridade quando a chave existe', () => {
    const choice = chooseProvider(envOf({ GEMINI_API_KEY: 'g', OPENROUTER_API_KEY: 'o', OPENROUTER_MODEL: 'x/y:free' }), GEMINI_DEFAULT);
    expect(choice).toEqual({ kind: 'gemini', apiKey: 'g', model: GEMINI_DEFAULT });
  });

  it('respeita GEMINI_MODEL quando definido', () => {
    const choice = chooseProvider(envOf({ GEMINI_API_KEY: 'g', GEMINI_MODEL: ' gemini-outro ' }), GEMINI_DEFAULT);
    expect(choice).toMatchObject({ kind: 'gemini', model: 'gemini-outro' });
  });

  it('sem chave nenhuma: nenhum provedor', () => {
    expect(chooseProvider(envOf({}), GEMINI_DEFAULT)).toEqual({ kind: 'none', reason: 'no_key' });
  });

  it('OpenRouter sem modelo definido não cai mais num modelo gratuito padrão', () => {
    const choice = chooseProvider(envOf({ OPENROUTER_API_KEY: 'o' }), GEMINI_DEFAULT);
    expect(choice).toEqual({ kind: 'none', reason: 'openrouter_model_missing' });
  });

  it.each([
    'deepseek/deepseek-chat-v3-0324:free',
    'meta-llama/llama-3.3-70b-instruct:FREE',
    'openrouter/free',
    '  qualquer/modelo:free  ',
  ])('recusa modelo gratuito no OpenRouter: %s', (model) => {
    const choice = chooseProvider(envOf({ OPENROUTER_API_KEY: 'o', OPENROUTER_MODEL: model }), GEMINI_DEFAULT);
    expect(choice).toEqual({ kind: 'none', reason: 'openrouter_free_model' });
  });

  it('aceita modelo pago definido explicitamente', () => {
    const choice = chooseProvider(envOf({ OPENROUTER_API_KEY: 'o', OPENROUTER_MODEL: 'deepseek/deepseek-chat-v3-0324' }), GEMINI_DEFAULT);
    expect(choice).toEqual({ kind: 'openrouter', apiKey: 'o', model: 'deepseek/deepseek-chat-v3-0324' });
  });

  it('nome com "free" no meio não é tratado como gratuito', () => {
    expect(isFreeOpenRouterModel('empresa/freeform-chat')).toBe(false);
    expect(isFreeOpenRouterModel('empresa/modelo:free')).toBe(true);
  });

  it('todo pedido ao OpenRouter exige provedor que não guarda dados', () => {
    const body = buildOpenRouterBody('x/modelo-pago', 'Quanto gastei?', { systemInstruction: 'persona', jsonMode: true });
    expect(body).toEqual({
      model: 'x/modelo-pago',
      messages: [{ role: 'system', content: 'persona' }, { role: 'user', content: 'Quanto gastei?' }],
      temperature: 0.1,
      provider: { data_collection: 'deny' },
    });
  });

  it('não monta pedido para modelo gratuito nem por engano', () => {
    expect(() => buildOpenRouterBody('x/y:free', 'oi', {})).toThrow('openrouter_free_model');
  });
});
