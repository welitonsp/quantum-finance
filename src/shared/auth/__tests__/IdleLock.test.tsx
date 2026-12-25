import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdleLock } from '../IdleLock';
import { IDLE_LIMIT_MS, readLastActivity } from '../useIdleLock';

const KEY = 'qf:last-activity';
const start = new Date('2026-12-23T12:00:00Z').getTime();

function setup(freshLogin = false) {
  const onVerify = vi.fn<(code: string) => Promise<void>>().mockResolvedValue(undefined);
  const onLogout = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  render(<IdleLock freshLogin={freshLogin} onVerify={onVerify} onLogout={onLogout}><input aria-label="rascunho" /></IdleLock>);
  return { onVerify, onLogout };
}
const lock = () => screen.queryByRole('dialog', { name: 'Tela bloqueada' });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  vi.setSystemTime(start);
  localStorage.clear();
});
afterEach(() => { vi.useRealTimers(); });

describe('IdleLock', () => {
  it('bloqueia depois de 30 minutos parado e mantém o que estava aberto', async () => {
    const { onVerify } = setup();
    fireEvent.change(screen.getByLabelText('rascunho'), { target: { value: 'texto' } });
    act(() => { vi.advanceTimersByTime(IDLE_LIMIT_MS - 20_000); });
    expect(lock()).toBeNull();
    act(() => { vi.advanceTimersByTime(40_000); });
    expect(lock()).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Código de 6 números'), { target: { value: '123456' } });
    fireEvent.click(screen.getByRole('button', { name: 'Desbloquear' }));
    await waitFor(() => expect(lock()).toBeNull());
    expect(onVerify).toHaveBeenCalledWith('123456');
    expect(screen.getByLabelText('rascunho')).toHaveValue('texto');
  });

  it('usar o app renova o prazo', () => {
    setup();
    act(() => { vi.advanceTimersByTime(IDLE_LIMIT_MS - 60_000); });
    fireEvent.pointerDown(window);
    act(() => { vi.advanceTimersByTime(IDLE_LIMIT_MS - 60_000); });
    expect(lock()).toBeNull();
  });

  it('o primeiro toque depois do prazo bloqueia em vez de renovar', () => {
    setup();
    vi.setSystemTime(start + IDLE_LIMIT_MS + 1);
    fireEvent.pointerDown(window);
    expect(lock()).toBeInTheDocument();
    expect(readLastActivity()).toBe(start);
  });

  it('recarregar a página não contorna o bloqueio, mas um login novo sim', () => {
    localStorage.setItem(KEY, String(start - IDLE_LIMIT_MS));
    setup();
    expect(lock()).toBeInTheDocument();
  });

  it('login feito agora ignora o horário antigo', () => {
    localStorage.setItem(KEY, String(start - IDLE_LIMIT_MS));
    setup(true);
    expect(lock()).toBeNull();
    expect(readLastActivity()).toBe(start);
  });

  it('código errado mantém bloqueado e sair encerra a sessão', async () => {
    localStorage.setItem(KEY, String(start - IDLE_LIMIT_MS));
    const { onVerify, onLogout } = setup();
    onVerify.mockRejectedValueOnce(new Error('x'));
    fireEvent.change(screen.getByLabelText('Código de 6 números'), { target: { value: '000000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Desbloquear' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Código inválido');
    expect(lock()).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sair da conta' }));
    await waitFor(() => expect(onLogout).toHaveBeenCalledOnce());
  });

  it('desbloquear em outra aba libera esta', () => {
    localStorage.setItem(KEY, String(start - IDLE_LIMIT_MS));
    setup();
    localStorage.setItem(KEY, String(start));
    act(() => { window.dispatchEvent(new Event('storage')); });
    expect(lock()).toBeNull();
  });
});
