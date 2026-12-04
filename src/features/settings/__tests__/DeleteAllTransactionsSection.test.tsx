import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, exportMock, toastSuccess } = vi.hoisted(() => {
  const client = {
    auth: {
      getUser:            vi.fn(),
      signInWithPassword: vi.fn(),
      mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() },
    },
    rpc: vi.fn(),
  };
  return { client, exportMock: vi.fn(), toastSuccess: vi.fn() };
});

vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../../shared/services/supabase/dataPrivacySupabase', () => ({ exportAllUserDataSupabase: exportMock }));
vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: toastSuccess, error: vi.fn() }) }));

import DeleteAllTransactionsSection from '../DeleteAllTransactionsSection';
import {
  deleteAllTransactionsWithPassword,
  DeleteAllTransactionsError,
} from '../../../shared/services/supabase/deleteAllTransactionsSupabase';

function setup({ totp = false, password = 'certa', rpc = { data: 767 as number | null, error: null as unknown } } = {}) {
  client.auth.getUser.mockResolvedValue({ data: { user: { email: 'pessoa@exemplo.com' } } });
  client.auth.signInWithPassword.mockImplementation(async ({ password: p }: { password: string }) =>
    ({ error: p === password ? null : { message: 'invalid' } }));
  client.auth.mfa.listFactors.mockResolvedValue({
    data: { totp: totp ? [{ id: 'f1', status: 'verified', friendly_name: null }] : [] }, error: null,
  });
  client.auth.mfa.challengeAndVerify.mockImplementation(async ({ code }: { code: string }) =>
    ({ error: code === '123456' ? null : { message: 'bad' } }));
  client.rpc.mockResolvedValue(rpc);
}

beforeEach(() => {
  vi.clearAllMocks();
  exportMock.mockResolvedValue(undefined);
});

describe('deleteAllTransactionsWithPassword', () => {
  it('confere a senha, baixa a cópia e só então apaga', async () => {
    setup();
    const order: string[] = [];
    client.auth.signInWithPassword.mockImplementationOnce(async () => { order.push('senha'); return { error: null }; });
    exportMock.mockImplementationOnce(async () => { order.push('copia'); });
    client.rpc.mockImplementationOnce(async () => { order.push('rpc'); return { data: 767, error: null }; });

    await expect(deleteAllTransactionsWithPassword('certa', '', exportMock)).resolves.toBe(767);
    expect(order).toEqual(['senha', 'copia', 'rpc']);
    expect(client.rpc).toHaveBeenCalledWith('delete_all_my_transactions');
  });

  it('senha errada não baixa nem apaga nada', async () => {
    setup();
    await expect(deleteAllTransactionsWithPassword('errada', '', exportMock))
      .rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(exportMock).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('com autenticador: exige o código e recusa código errado', async () => {
    setup({ totp: true });
    await expect(deleteAllTransactionsWithPassword('certa', '')).rejects.toMatchObject({ code: 'TOTP_REQUIRED' });
    await expect(deleteAllTransactionsWithPassword('certa', '000000')).rejects.toMatchObject({ code: 'WRONG_TOTP' });
    expect(client.rpc).not.toHaveBeenCalled();
    await expect(deleteAllTransactionsWithPassword('certa', '123 456')).resolves.toBe(767);
  });

  it('sem e-mail na conta e recusa do banco viram códigos estáveis', async () => {
    setup();
    client.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(deleteAllTransactionsWithPassword('certa', '')).rejects.toMatchObject({ code: 'NO_PASSWORD_LOGIN' });

    setup({ rpc: { data: null, error: { code: 'QF401' } } });
    await expect(deleteAllTransactionsWithPassword('certa', '')).rejects.toMatchObject({ code: 'REQUIRES_RECENT_LOGIN' });

    setup({ rpc: { data: null, error: { code: 'XX000' } } });
    const err = await deleteAllTransactionsWithPassword('certa', '').catch(e => e);
    expect(err).toBeInstanceOf(DeleteAllTransactionsError);
    expect(err.code).toBe('DELETE_FAILED');
  });
});

describe('DeleteAllTransactionsSection', () => {
  it('pede a senha e exclui, avisando quantos lançamentos saíram', async () => {
    setup();
    render(<DeleteAllTransactionsSection uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir todos os lançamentos' }));

    const submit = screen.getByRole('button', { name: 'Excluir tudo' });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    fireEvent.click(submit);

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringContaining('767')));
    expect(exportMock).toHaveBeenCalledWith('u1');
    expect(screen.queryByLabelText('Digite sua senha para confirmar')).not.toBeInTheDocument();
  });

  it('senha errada mostra o erro e não apaga', async () => {
    setup();
    render(<DeleteAllTransactionsSection uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir todos os lançamentos' }));
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir tudo' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Senha incorreta');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('com autenticador mostra o campo do código', async () => {
    setup({ totp: true });
    render(<DeleteAllTransactionsSection uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir todos os lançamentos' }));
    expect(await screen.findByLabelText('Código do autenticador')).toBeInTheDocument();
  });

  it('Cancelar fecha sem apagar', () => {
    setup();
    render(<DeleteAllTransactionsSection uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir todos os lançamentos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Excluir todos os lançamentos' })).toBeInTheDocument();
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
