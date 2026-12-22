import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { NavigationProvider, useNavigation } from './NavigationContext';

function Probe() {
  const { currentPage, setCurrentPage } = useNavigation();
  return (
    <>
      <output>{currentPage}</output>
      {['dashboard', 'accounts', 'debts'].map(p => <button key={p} onClick={() => setCurrentPage(p)}>{p}</button>)}
    </>
  );
}
const mount = () => render(<NavigationProvider><Probe /></NavigationProvider>);
const page = () => screen.getByRole('status').textContent;
const go = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('NavigationProvider — endereço por tela', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'));
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('voltar retorna à tela anterior', async () => {
    mount();
    go('accounts'); go('debts');
    expect(window.location.hash).toBe('#/debts');
    act(() => window.history.back());
    await waitFor(() => expect(page()).toBe('accounts'));
    act(() => window.history.back());
    await waitFor(() => expect(page()).toBe('dashboard'));
    expect(window.location.hash).toBe('');
  });

  it('recarregar mantém a tela', () => {
    window.history.replaceState(null, '', '/#/accounts');
    mount();
    expect(page()).toBe('accounts');
  });

  it('repetir a mesma tela não enche o histórico', () => {
    mount();
    go('accounts');
    const length = window.history.length;
    go('accounts');
    expect(window.history.length).toBe(length);
  });

  it.each(['#/nao-existe', '#access_token=x', '#/../accounts'])('%s abre Hoje e não mexe no endereço', hash => {
    window.history.replaceState(null, '', `/${hash}`);
    mount();
    expect(page()).toBe('dashboard');
    expect(window.location.hash).toBe(hash);
  });

  it('ao encerrar a sessão, limpa a tela do endereço', () => {
    const { unmount } = mount();
    go('debts');
    unmount();
    expect(window.location.hash).toBe('');
  });
});
