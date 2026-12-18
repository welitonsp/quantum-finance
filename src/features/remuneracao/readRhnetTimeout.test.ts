import { afterEach, describe, expect, it, vi } from 'vitest';
import { READ_TIMEOUT_MESSAGE, READ_TIMEOUT_MS, RhnetReadError, withReadTimeout } from './readRhnetPayslip';

afterEach(() => vi.useRealTimers());

describe('IR-006b · tempo máximo na leitura do PDF do RHNet', () => {
  it('leitura que não termina é interrompida no prazo, com mensagem clara, e encerra a tarefa', async () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    const result = withReadTimeout(new Promise<never>(() => undefined), READ_TIMEOUT_MS, onTimeout);
    const assertion = expect(result).rejects.toThrow(READ_TIMEOUT_MESSAGE);
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS - 1);
    expect(onTimeout).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await assertion;
    await expect(result).rejects.toBeInstanceOf(RhnetReadError);
    expect(onTimeout).toHaveBeenCalledTimes(1);
  });

  it('leitura dentro do prazo devolve o resultado e não encerra nada', async () => {
    vi.useFakeTimers();
    const onTimeout = vi.fn();
    await expect(withReadTimeout(Promise.resolve('ok'), READ_TIMEOUT_MS, onTimeout)).resolves.toBe('ok');
    await vi.advanceTimersByTimeAsync(READ_TIMEOUT_MS * 2);
    expect(onTimeout).not.toHaveBeenCalled();
  });

  it('erro da leitura dentro do prazo passa adiante; rejeição depois do prazo não vaza', async () => {
    vi.useFakeTimers();
    await expect(withReadTimeout(Promise.reject(new Error('quebrado')), READ_TIMEOUT_MS, () => undefined)).rejects.toThrow('quebrado');
    let rejectLate!: (e: Error) => void;
    const late = withReadTimeout(new Promise<never>((_, reject) => { rejectLate = reject; }), 10, () => rejectLate(new Error('destruído')));
    const assertion = expect(late).rejects.toThrow(READ_TIMEOUT_MESSAGE);
    await vi.advanceTimersByTimeAsync(10);
    await assertion;
  });

  it('prazo é de 20 segundos', () => {
    expect(READ_TIMEOUT_MS).toBe(20_000);
  });
});
