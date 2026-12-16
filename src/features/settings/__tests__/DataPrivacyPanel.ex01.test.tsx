// EX01 — o painel mostra as coleções que faltaram na cópia, permite nova
// tentativa e só exclui sem elas depois de um aceite explícito. Dados fictícios.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

const h = vi.hoisted(() => ({
  exportAllUserData: vi.fn(),
  deleteUserAccount: vi.fn(),
  logDataProcessingEvent: vi.fn(),
}));

vi.mock('../../../shared/services/DataPrivacyService', () => ({
  exportAllUserData: h.exportAllUserData,
  deleteUserAccount: h.deleteUserAccount,
}));
vi.mock('../../../shared/services/UserConsentsService', () => ({
  getUserConsents: vi.fn().mockResolvedValue({ analytics: false, ai: false }),
  saveUserConsents: vi.fn().mockResolvedValue(undefined),
}));
vi.mock('../../../shared/services/DataProcessingLog', () => ({
  logDataProcessingEvent: h.logDataProcessingEvent,
  getDataProcessingLog: vi.fn().mockResolvedValue([]),
}));
vi.mock('../../../shared/config/backend', () => ({ DATA_BACKEND: 'firebase' }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import DataPrivacyPanel from '../DataPrivacyPanel';

function incomplete(tables: string[]) {
  return Object.assign(new Error('EXPORT_INCOMPLETE'), { name: 'ExportIncompleteError', unavailableCollections: tables });
}

async function openConfirm() {
  render(<DataPrivacyPanel uid="u-sintetico" />);
  fireEvent.click(await screen.findByText('Excluir minha conta'));
  fireEvent.change(screen.getByPlaceholderText('EXCLUIR'), { target: { value: 'EXCLUIR' } });
}

beforeEach(() => {
  Object.values(h).forEach((fn) => fn.mockReset());
  h.logDataProcessingEvent.mockResolvedValue(undefined);
});

describe('DataPrivacyPanel — EX01', () => {
  it('cópia incompleta: avisa, lista a coleção e não oferece prosseguir sem aceite', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(incomplete(['recurring_execution_links']));
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));

    expect(await screen.findByRole('alert')).toHaveTextContent('A conta não foi excluída');
    expect(screen.getByText('Execuções de recorrências (recurring_execution_links)')).toBeInTheDocument();
    expect(h.deleteUserAccount).toHaveBeenCalledTimes(1);
    expect(h.deleteUserAccount).toHaveBeenLastCalledWith('u-sintetico', undefined);
    expect(screen.getByText('Excluir sem essas coleções')).toBeDisabled();
  });

  it('tentar novamente repete a cópia sem aceitar nada', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(incomplete(['goals'])).mockResolvedValueOnce(undefined);
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    fireEvent.click(await screen.findByText('Tentar novamente'));
    await waitFor(() => expect(h.deleteUserAccount).toHaveBeenCalledTimes(2));
    expect(h.deleteUserAccount).toHaveBeenLastCalledWith('u-sintetico', undefined);
  });

  it('prosseguir exige marcar o aceite e envia exatamente a lista revisada', async () => {
    h.deleteUserAccount
      .mockRejectedValueOnce(incomplete(['recurring_execution_links']))
      .mockResolvedValueOnce(undefined);
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    fireEvent.click(await screen.findByLabelText('Revisei a lista e aceito excluir a conta sem cópia dessas coleções.'));
    fireEvent.click(screen.getByText('Excluir sem essas coleções'));
    await waitFor(() => expect(h.deleteUserAccount).toHaveBeenCalledTimes(2));
    expect(h.deleteUserAccount).toHaveBeenLastCalledWith('u-sintetico', {
      acceptMissingCollections: ['recurring_execution_links'],
    });
  });

  it('cancelar limpa a lista e o aceite', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(incomplete(['goals']));
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    await screen.findByText('Metas (goals)');
    fireEvent.click(screen.getByText('Cancelar'));
    expect(screen.queryByText('Metas (goals)')).not.toBeInTheDocument();
    fireEvent.click(screen.getByText('Excluir minha conta'));
    expect(screen.queryByText('Excluir sem essas coleções')).not.toBeInTheDocument();
  });

  it('sessão vencida: pede login e não oferece prosseguir', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(new Error('REQUIRES_RECENT_LOGIN'));
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    expect(await screen.findByRole('alert')).toHaveTextContent('faça login novamente');
    expect(screen.queryByText('Excluir sem essas coleções')).not.toBeInTheDocument();
  });

  it('não repete a exclusão após o banco rejeitar a versão da folha', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(new Error('PAYROLL_COPY_OUTDATED'));
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    expect(await screen.findByRole('alert')).toHaveTextContent('a cópia da folha precisa ser refeita');
    expect(screen.queryByText('Excluir sem essas coleções')).not.toBeInTheDocument();
    expect(h.deleteUserAccount).toHaveBeenCalledTimes(1);
  });

  it('exportação avulsa incompleta mostra a lista e permite tentar de novo', async () => {
    h.exportAllUserData
      .mockResolvedValueOnce({ unavailableCollections: ['push_tokens'], sessionRejected: false })
      .mockResolvedValueOnce({ unavailableCollections: [], sessionRejected: false });
    render(<DataPrivacyPanel uid="u-sintetico" />);
    fireEvent.click(await screen.findByText('Baixar meus dados'));
    expect(await screen.findByText('Notificações (push_tokens)')).toBeInTheDocument();
    fireEvent.click(screen.getByText('Tentar exportar novamente'));
    await waitFor(() => expect(screen.queryByText('Notificações (push_tokens)')).not.toBeInTheDocument());
    expect(h.exportAllUserData).toHaveBeenCalledTimes(2);
  });
});

describe('DataPrivacyPanel — D1 grupos', () => {
  it('valor em aberto em grupo: explica o bloqueio e não oferece excluir sem cópia', async () => {
    h.deleteUserAccount.mockRejectedValueOnce(new Error('GROUP_OBLIGATIONS_OPEN'));
    await openConfirm();
    fireEvent.click(screen.getByText('Confirmar exclusão'));
    expect(await screen.findByRole('alert')).toHaveTextContent('valores em aberto em grupos compartilhados');
    expect(screen.queryByText('Excluir sem essas coleções')).not.toBeInTheDocument();
  });
});
