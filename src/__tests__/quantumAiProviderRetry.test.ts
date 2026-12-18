// Novas tentativas da função quantum-ai quando a IA gratuita do Google está
// ocupada (503 em 18/12/2026): só erros passageiros, dentro do prazo, com o
// modelo reserva na 2ª tentativa.
import { describe, expect, it } from 'vitest';
import {
  MIN_ATTEMPT_MS,
  isTransientProviderError,
  modelForAttempt,
  withProviderRetry,
} from '../../supabase/functions/quantum-ai/providerRetry';
import { aiErrorMessage } from '../features/ai-chat/GeminiService';
import { QuantumAiError } from '../features/ai-chat/quantumAiSupabase';

function fakeClock() {
  let t = 0;
  const waits: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => { waits.push(ms); t += ms; },
    advance: (ms: number) => { t += ms; },
    waits,
  };
}

describe('isTransientProviderError', () => {
  it('trata 429/500/502/503/504 e tempo esgotado como passageiros', () => {
    for (const s of [429, 500, 502, 503, 504]) {
      expect(isTransientProviderError(new Error(`gemini_http_${s}`))).toBe(true);
    }
    const timeout = new Error('Signal timed out.');
    timeout.name = 'TimeoutError';
    expect(isTransientProviderError(timeout)).toBe(true);
    expect(isTransientProviderError(new Error('openrouter_http_503'))).toBe(true);
  });

  it('não repete erro de pedido nem resposta vazia', () => {
    for (const m of ['gemini_http_400', 'gemini_http_401', 'gemini_http_403', 'gemini_http_404', 'gemini_empty']) {
      expect(isTransientProviderError(new Error(m))).toBe(false);
    }
    expect(isTransientProviderError('gemini_http_503')).toBe(false);
  });
});

describe('modelForAttempt', () => {
  it('usa principal, reserva, principal', () => {
    expect([0, 1, 2].map(i => modelForAttempt(i, 'a', 'b'))).toEqual(['a', 'b', 'a']);
  });
  it('sem reserva (ou igual ao principal) fica no principal', () => {
    expect(modelForAttempt(1, 'a', null)).toBe('a');
    expect(modelForAttempt(1, 'a', 'a')).toBe('a');
  });
});

describe('withProviderRetry', () => {
  it('respeita o teto por tentativa e deixa tempo para o modelo reserva', async () => {
    const clock = fakeClock();
    const timeouts: number[] = [];
    const out = await withProviderRetry(async (i, timeoutMs) => {
      timeouts.push(timeoutMs);
      clock.advance(timeoutMs);
      if (i === 0) { const e = new Error('Signal timed out.'); e.name = 'TimeoutError'; throw e; }
      return 'ok';
    }, { budgetMs: 45_000, attemptCapMs: 24_000, now: clock.now, sleep: clock.sleep });
    expect(out).toBe('ok');
    expect(timeouts[0]).toBe(24_000);
    expect(timeouts[1]).toBe(20_000);
  });

  it('responde na 2ª tentativa depois de um 503', async () => {
    const clock = fakeClock();
    const calls: number[] = [];
    const out = await withProviderRetry(async (i) => {
      calls.push(i);
      if (i === 0) throw new Error('gemini_http_503');
      return 'ok';
    }, { budgetMs: 45_000, now: clock.now, sleep: clock.sleep });
    expect(out).toBe('ok');
    expect(calls).toEqual([0, 1]);
    expect(clock.waits).toEqual([1_000]);
  });

  it('para em 3 tentativas e relança o último erro', async () => {
    const clock = fakeClock();
    let n = 0;
    await expect(withProviderRetry(async () => { n++; throw new Error('gemini_http_503'); },
      { budgetMs: 45_000, now: clock.now, sleep: clock.sleep })).rejects.toThrow('gemini_http_503');
    expect(n).toBe(3);
    expect(clock.waits).toEqual([1_000, 2_500]);
  });

  it('erro de pedido não ganha nova tentativa', async () => {
    const clock = fakeClock();
    let n = 0;
    await expect(withProviderRetry(async () => { n++; throw new Error('gemini_http_400'); },
      { budgetMs: 45_000, now: clock.now, sleep: clock.sleep })).rejects.toThrow('gemini_http_400');
    expect(n).toBe(1);
  });

  it('não começa outra tentativa se o prazo não comporta', async () => {
    const clock = fakeClock();
    let n = 0;
    await expect(withProviderRetry(async () => {
      n++;
      clock.advance(40_000);
      throw new Error('gemini_http_503');
    }, { budgetMs: 45_000, now: clock.now, sleep: clock.sleep })).rejects.toThrow('gemini_http_503');
    expect(n).toBe(1);
  });

  it('dá a cada tentativa só o tempo que resta do prazo', async () => {
    const clock = fakeClock();
    const timeouts: number[] = [];
    await withProviderRetry(async (i, timeoutMs) => {
      timeouts.push(timeoutMs);
      clock.advance(10_000);
      if (i < 2) throw new Error('gemini_http_503');
      return 'ok';
    }, { budgetMs: 45_000, now: clock.now, sleep: clock.sleep });
    expect(timeouts).toEqual([45_000, 34_000, 21_500]);
    expect(timeouts.every(t => t >= MIN_ATTEMPT_MS)).toBe(true);
  });
});

describe('mensagem no app quando a IA do Google está ocupada', () => {
  it('mostra o aviso do servidor em vez de "verifique sua conexão"', () => {
    const busy = new QuantumAiError('unavailable', 'A IA gratuita do Google está sobrecarregada agora. Tente de novo em alguns minutos.', 'provider_busy');
    expect(aiErrorMessage(busy, 'callable_ai_chat')).toBe(busy.message);
  });

  it('outros erros seguem a mensagem genérica', () => {
    const internal = new QuantumAiError('internal', 'Falha no núcleo de IA.');
    expect(aiErrorMessage(internal, 'callable_ai_chat')).toMatch(/Não foi possível concluir a operação/);
  });
});
