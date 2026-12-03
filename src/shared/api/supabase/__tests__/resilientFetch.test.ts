import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createResilientFetch,
  DEFAULT_TIMEOUT_MS,
  FUNCTIONS_TIMEOUT_MS,
  SupabaseTimeoutError,
  timeoutFor,
} from '../resilientFetch';

const noSleep = () => Promise.resolve();
const ok = () => new Response('[]', { status: 200 });

/** fetch que nunca responde, mas rejeita quando o sinal é abortado (como o real). */
function hangingFetch() {
  return vi.fn((_input: RequestInfo | URL, init?: RequestInit) =>
    new Promise<Response>((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
    }),
  );
}

afterEach(() => vi.useRealTimers());

describe('timeoutFor', () => {
  it('20 s para REST e 60 s para funções de borda', () => {
    expect(timeoutFor('https://x.supabase.co/rest/v1/transactions')).toBe(DEFAULT_TIMEOUT_MS);
    expect(timeoutFor('https://x.supabase.co/functions/v1/quantum-ai')).toBe(FUNCTIONS_TIMEOUT_MS);
  });
});

describe('createResilientFetch', () => {
  it('repassa a resposta quando o servidor responde', async () => {
    const base = vi.fn(async () => ok());
    const res = await createResilientFetch(base, noSleep)('https://x/rest/v1/a');
    expect(res.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(1);
  });

  it('não repete quando há resposta HTTP de erro (500 chega ao chamador)', async () => {
    const base = vi.fn(async () => new Response('x', { status: 500 }));
    const res = await createResilientFetch(base, noSleep)('https://x/rest/v1/a');
    expect(res.status).toBe(500);
    expect(base).toHaveBeenCalledTimes(1);
  });

  it('leitura que falha por rede tenta de novo uma vez', async () => {
    const base = vi.fn()
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(ok());
    const res = await createResilientFetch(base, noSleep)('https://x/rest/v1/a');
    expect(res.status).toBe(200);
    expect(base).toHaveBeenCalledTimes(2);
  });

  it('escrita que falha por rede NÃO é repetida (evita lançamento duplicado)', async () => {
    const base = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    await expect(
      createResilientFetch(base, noSleep)('https://x/rest/v1/rpc/create_transfer', { method: 'POST' }),
    ).rejects.toThrow('Failed to fetch');
    expect(base).toHaveBeenCalledTimes(1);
  });

  it('sem resposta: aborta no tempo limite com erro claro', async () => {
    vi.useFakeTimers();
    const base = hangingFetch();
    const p = createResilientFetch(base, noSleep)('https://x/rest/v1/rpc/x', { method: 'POST' });
    const assertion = expect(p).rejects.toBeInstanceOf(SupabaseTimeoutError);
    await vi.advanceTimersByTimeAsync(DEFAULT_TIMEOUT_MS + 1);
    await assertion;
  });

  it('respeita o cancelamento de quem chamou, sem nova tentativa', async () => {
    const base = hangingFetch();
    const ctrl = new AbortController();
    const p = createResilientFetch(base, noSleep)('https://x/rest/v1/a', { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toThrow();
    expect(base).toHaveBeenCalledTimes(1);
  });
});
