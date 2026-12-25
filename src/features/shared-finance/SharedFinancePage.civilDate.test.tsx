import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SharedFinancePage from './SharedFinancePage';

const { addExpense } = vi.hoisted(() => ({ addExpense: vi.fn() }));

// Sem banco nos testes: toda tabela está lida e vazia.
vi.mock('../../hooks/supabase/useSupabaseTable', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSupabaseTable: () => ({ items: [], loading: false, error: null, refresh: async () => undefined, readyUid: '' }),
}));
vi.mock('./hooks/useGroups', () => ({
  useGroups: () => ({
    groups: [{
      id: 'grupo-ficticio',
      name: 'Grupo Fictício',
      ownerUid: 'outra-pessoa',
      memberUids: ['pessoa-ficticia', 'outra-pessoa'],
      members: [{ uid: 'outra-pessoa', displayName: 'Outra Pessoa' }],
      createdAt: '2026-12-01T12:00:00Z',
      updatedAt: '2026-12-01T12:00:00Z',
      schemaVersion: 1,
    }],
    loading: false,
  }),
  useGroupExpenses: () => ({ expenses: [], loading: false, addExpense }),
  useGroupInvites: () => ({ invites: [] }),
}));

function openExpense() {
  fireEvent.click(screen.getByRole('button', { name: /Grupo Fictício/ }));
  fireEvent.click(screen.getByRole('button', { name: 'Despesa' }));
  return screen.getByRole('dialog', { name: 'Adicionar despesa' });
}

function dateInput(dialog: HTMLElement) {
  const input = dialog.querySelector<HTMLInputElement>('input[type="date"]');
  if (!input) throw new Error('Campo de data não encontrado');
  return input;
}

function fakeLocalTime(day: number, hour: number, minute: number) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, day, hour, minute));
}

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  addExpense.mockReset();
});

describe('data civil de nova despesa compartilhada', () => {
  it('sugere o dia local mesmo quando o UTC já virou', () => {
    fakeLocalTime(10, 22, 30);
    render(<SharedFinancePage uid="pessoa-ficticia" displayName="Pessoa Fictícia" />);
    expect(dateInput(openExpense()).value).toBe('2026-12-10');
  });

  it('envia ao cadastro simulado a data civil sugerida', async () => {
    fakeLocalTime(10, 22, 30);
    addExpense.mockResolvedValue(undefined);
    render(<SharedFinancePage uid="pessoa-ficticia" displayName="Pessoa Fictícia" />);
    const dialog = openExpense();
    fireEvent.change(within(dialog).getByPlaceholderText('Descrição'), { target: { value: 'Despesa fictícia' } });
    fireEvent.change(within(dialog).getByPlaceholderText('Valor (R$)'), { target: { value: '12' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar Despesa' }));
    await waitFor(() => expect(addExpense).toHaveBeenCalledWith(
      'grupo-ficticio',
      expect.objectContaining({ date: '2026-12-10', totalCents: 1200 }),
    ));
    expect(addExpense).toHaveBeenCalledTimes(1);
  });

  it('preserva a data escolhida ao redigir e salvar a despesa', async () => {
    fakeLocalTime(10, 22, 30);
    addExpense.mockResolvedValue(undefined);
    render(<SharedFinancePage uid="pessoa-ficticia" displayName="Pessoa Fictícia" />);
    const dialog = openExpense();
    fireEvent.change(dateInput(dialog), { target: { value: '2026-12-08' } });
    fireEvent.change(within(dialog).getByPlaceholderText('Descrição'), { target: { value: 'Outra despesa fictícia' } });
    fireEvent.change(within(dialog).getByPlaceholderText('Valor (R$)'), { target: { value: '12' } });
    expect(dateInput(dialog).value).toBe('2026-12-08');
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar Despesa' }));
    await waitFor(() => expect(addExpense).toHaveBeenCalledWith(
      'grupo-ficticio',
      expect.objectContaining({ date: '2026-12-08', totalCents: 1200 }),
    ));
  });
});
