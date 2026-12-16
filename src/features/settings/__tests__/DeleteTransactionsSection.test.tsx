import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { client, exportMock, toastSuccess, countCalls } = vi.hoisted(() => {
  const countCalls: Array<Array<[string, ...unknown[]]>> = [];
  const state = { count: 767 as number | null };
  const makeQuery = () => {
    const calls: Array<[string, ...unknown[]]> = [];
    countCalls.push(calls);
    const q = {
      select: (...a: unknown[]) => { calls.push(['select', ...a]); return q; },
      is:     (...a: unknown[]) => { calls.push(['is', ...a]); return q; },
      gte:    (...a: unknown[]) => { calls.push(['gte', ...a]); return q; },
      lte:    (...a: unknown[]) => { calls.push(['lte', ...a]); return q; },
      then:   (res: (v: { count: number | null; error: null }) => unknown) => Promise.resolve({ count: state.count, error: null }).then(res),
    };
    return q;
  };
  const client = {
    auth: {
      getUser:            vi.fn(),
      signInWithPassword: vi.fn(),
      mfa: { listFactors: vi.fn(), challengeAndVerify: vi.fn() },
    },
    rpc:   vi.fn(),
    from:  vi.fn(() => makeQuery()),
    state,
  };
  return { client, exportMock: vi.fn(), toastSuccess: vi.fn(), countCalls };
});

vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../../shared/services/supabase/dataPrivacySupabase', () => ({ exportAllUserDataSupabase: exportMock }));
vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: toastSuccess, error: vi.fn() }) }));

import DeleteTransactionsSection, { exportBeforePeriodDelete } from '../DeleteTransactionsSection';
import {
  countTransactionsInPeriod,
  deleteTransactionsWithPassword,
  DeleteTransactionsError,
  isValidPeriod,
} from '../../../shared/services/supabase/deleteTransactionsSupabase';

const ALL  = { from: null, to: null };
const Y2026 = { from: '2026-01-01', to: '2026-12-31' };

function setup({ totp = false, password = 'certa', rpc = { data: 767 as number | null, error: null as unknown }, count = 767 as number | null } = {}) {
  client.state.count = count;
  client.auth.getUser.mockResolvedValue({ data: { user: { email: 'pessoa@exemplo.com' } } });
  client.auth.signInWithPassword.mockImplementation(async ({ password: p }: { password: string }) =>
    ({ error: p === password ? null : { message: 'invalid' } }));
  client.auth.mfa.listFactors.mockResolvedValue({
    data: { totp: totp ? [{ id: 'f1', status: 'verified', friendly_name: null }] : [] }, error: null,
  });
  client.auth.mfa.challengeAndVerify.mockImplementation(async ({ code }: { code: string }) =>
    ({ error: code === '123456' ? null : { message: 'bad' } }));
  client.rpc.mockResolvedValue(rpc);
  exportMock.mockReset().mockResolvedValue({ unavailableCollections: [], sessionRejected: false });
}

beforeEach(() => {
  vi.clearAllMocks();
  countCalls.length = 0;
  exportMock.mockResolvedValue(undefined);
});

describe('isValidPeriod / countTransactionsInPeriod', () => {
  it('valida datas ISO e a ordem', () => {
    expect(isValidPeriod(ALL)).toBe(true);
    expect(isValidPeriod(Y2026)).toBe(true);
    expect(isValidPeriod({ from: '2026-12-31', to: '2026-01-01' })).toBe(false);
    expect(isValidPeriod({ from: '31/12/2026', to: null })).toBe(false);
  });

  it('conta só os ativos do período', async () => {
    setup({ count: 42 });
    await expect(countTransactionsInPeriod(Y2026)).resolves.toBe(42);
    expect(countCalls[0]).toEqual([
      ['select', 'id', { count: 'exact', head: true }],
      ['is', 'deleted_at', null],
      ['gte', 'date', '2026-01-01'],
      ['lte', 'date', '2026-12-31'],
    ]);
    await expect(countTransactionsInPeriod({ from: '2026-02-01', to: '2026-01-01' })).resolves.toBeNull();
  });
});

describe('deleteTransactionsWithPassword', () => {
  it('confere a senha, baixa a cópia e só então apaga o período', async () => {
    setup();
    const order: string[] = [];
    client.auth.signInWithPassword.mockImplementationOnce(async () => { order.push('senha'); return { error: null }; });
    exportMock.mockImplementationOnce(async () => { order.push('copia'); });
    client.rpc.mockImplementationOnce(async () => { order.push('rpc'); return { data: 767, error: null }; });

    await expect(deleteTransactionsWithPassword('certa', '', Y2026, exportMock)).resolves.toBe(767);
    expect(order).toEqual(['senha', 'copia', 'rpc']);
    expect(client.rpc).toHaveBeenCalledWith('delete_my_transactions', { p_from: '2026-01-01', p_to: '2026-12-31' });
  });

  it('"tudo" manda os limites nulos', async () => {
    setup();
    await deleteTransactionsWithPassword('certa', '', ALL);
    expect(client.rpc).toHaveBeenCalledWith('delete_my_transactions', { p_from: null, p_to: null });
  });

  it('período invertido e senha errada não baixam nem apagam nada', async () => {
    setup();
    await expect(deleteTransactionsWithPassword('certa', '', { from: '2026-12-31', to: '2026-01-01' }, exportMock))
      .rejects.toMatchObject({ code: 'INVALID_PERIOD' });
    await expect(deleteTransactionsWithPassword('errada', '', Y2026, exportMock))
      .rejects.toMatchObject({ code: 'WRONG_PASSWORD' });
    expect(client.auth.signInWithPassword).toHaveBeenCalledTimes(1);
    expect(exportMock).not.toHaveBeenCalled();
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('com autenticador: exige o código e recusa código errado', async () => {
    setup({ totp: true });
    await expect(deleteTransactionsWithPassword('certa', '', Y2026)).rejects.toMatchObject({ code: 'TOTP_REQUIRED' });
    await expect(deleteTransactionsWithPassword('certa', '000000', Y2026)).rejects.toMatchObject({ code: 'WRONG_TOTP' });
    expect(client.rpc).not.toHaveBeenCalled();
    await expect(deleteTransactionsWithPassword('certa', '123 456', Y2026)).resolves.toBe(767);
  });

  it('sem e-mail na conta e recusa do banco viram códigos estáveis', async () => {
    setup();
    client.auth.getUser.mockResolvedValueOnce({ data: { user: null } });
    await expect(deleteTransactionsWithPassword('certa', '', ALL)).rejects.toMatchObject({ code: 'NO_PASSWORD_LOGIN' });

    setup({ rpc: { data: null, error: { code: 'QF401' } } });
    await expect(deleteTransactionsWithPassword('certa', '', ALL)).rejects.toMatchObject({ code: 'REQUIRES_RECENT_LOGIN' });

    setup({ rpc: { data: null, error: { code: '22023' } } });
    await expect(deleteTransactionsWithPassword('certa', '', ALL)).rejects.toMatchObject({ code: 'INVALID_PERIOD' });

    setup({ rpc: { data: null, error: { code: 'XX000' } } });
    const err = await deleteTransactionsWithPassword('certa', '', ALL).catch(e => e);
    expect(err).toBeInstanceOf(DeleteTransactionsError);
    expect(err.code).toBe('DELETE_FAILED');
  });
});

describe('DeleteTransactionsSection', () => {
  const openSection = () => {
    render(<DeleteTransactionsSection uid="u1" currentYear={2026} />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir lançamentos em lote' }));
  };

  it('por padrão exclui o ano atual: mostra quantos e avisa ao final', async () => {
    setup();
    openSection();
    expect(screen.getByLabelText('Ano')).toHaveValue('2026');
    expect(await screen.findByText('Serão excluídos 767 lançamento(s): os lançamentos de 2026.')).toBeInTheDocument();

    const submit = screen.getByRole('button', { name: 'Excluir 767 lançamento(s)' });
    expect(submit).toBeDisabled();
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    fireEvent.click(submit);

    await waitFor(() => expect(toastSuccess).toHaveBeenCalledWith(expect.stringContaining('767')));
    expect(client.rpc).toHaveBeenCalledWith('delete_my_transactions', { p_from: '2026-01-01', p_to: '2026-12-31' });
    expect(exportMock).toHaveBeenCalledWith('u1');
    expect(screen.queryByLabelText('Digite sua senha para confirmar')).not.toBeInTheDocument();
  });

  it('período de/até: recusa datas invertidas e apaga o intervalo escolhido', async () => {
    setup({ count: 12 });
    openSection();
    fireEvent.change(screen.getByLabelText('O que excluir'), { target: { value: 'range' } });
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-03-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-01-31' } });
    expect(screen.getByText(/Período inválido/)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-03-31' } });
    expect(await screen.findByText('Serão excluídos 12 lançamento(s): os lançamentos de 01/03/2026 a 31/03/2026.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir 12 lançamento(s)' }));
    await waitFor(() => expect(client.rpc).toHaveBeenCalledWith('delete_my_transactions', { p_from: '2026-03-01', p_to: '2026-03-31' }));
  });

  it('período sem lançamentos não deixa confirmar', async () => {
    setup({ count: 0 });
    openSection();
    expect(await screen.findByText('Não há lançamentos nesse período.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    expect(screen.getByRole('button', { name: 'Excluir' })).toBeDisabled();
  });

  it('senha errada mostra o erro e não apaga', async () => {
    setup();
    openSection();
    await screen.findByText(/Serão excluídos/);
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'errada' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir 767 lançamento(s)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Senha incorreta');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('com autenticador mostra o campo do código', async () => {
    setup({ totp: true });
    openSection();
    expect(await screen.findByLabelText('Código do autenticador')).toBeInTheDocument();
  });

  it('Cancelar fecha sem apagar', () => {
    setup();
    openSection();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(screen.getByRole('button', { name: 'Excluir lançamentos em lote' })).toBeInTheDocument();
    expect(client.rpc).not.toHaveBeenCalled();
  });
});

describe('EX01b — exclusão por período só segue com cópia dos lançamentos', () => {
  const submitWithPassword = async () => {
    render(<DeleteTransactionsSection uid="u1" currentYear={2026} />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir lançamentos em lote' }));
    await screen.findByText(/Serão excluídos/);
    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir 767 lançamento(s)' }));
  };

  it('transactions indisponível: avisa e não chama a RPC', async () => {
    setup();
    exportMock.mockResolvedValue({ unavailableCollections: ['transactions'], sessionRejected: false });
    await submitWithPassword();
    expect(await screen.findByRole('alert')).toHaveTextContent('Nada foi excluído');
    expect(client.rpc).not.toHaveBeenCalled();
  });

  it('segunda página do histórico falhando bloqueia; nova tentativa completa prossegue', async () => {
    setup();
    exportMock
      .mockResolvedValueOnce({ unavailableCollections: ['transaction_history'], sessionRejected: false })
      .mockResolvedValueOnce({ unavailableCollections: [], sessionRejected: false });
    await submitWithPassword();
    expect(await screen.findByRole('alert')).toHaveTextContent('cópia dos lançamentos');
    expect(client.rpc).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Digite sua senha para confirmar'), { target: { value: 'certa' } });
    fireEvent.click(screen.getByRole('button', { name: 'Excluir 767 lançamento(s)' }));
    await waitFor(() => expect(client.rpc).toHaveBeenCalledTimes(1));
  });

  it('tabela opcional sem relação não bloqueia', async () => {
    setup();
    exportMock.mockResolvedValue({ unavailableCollections: ['recurring_execution_links'], sessionRejected: false });
    await submitWithPassword();
    await waitFor(() => expect(client.rpc).toHaveBeenCalledTimes(1));
  });

  it('sessão vencida durante a cópia pede nova confirmação de identidade', async () => {
    setup();
    exportMock.mockResolvedValue({ unavailableCollections: ['transactions'], sessionRejected: true });
    await expect(exportBeforePeriodDelete('u1')).rejects.toMatchObject({ code: 'REQUIRES_RECENT_LOGIN' });
    await expect(deleteTransactionsWithPassword('certa', '', Y2026, () => exportBeforePeriodDelete('u1')))
      .rejects.toMatchObject({ code: 'REQUIRES_RECENT_LOGIN' });
    expect(client.rpc).not.toHaveBeenCalled();
  });
});
