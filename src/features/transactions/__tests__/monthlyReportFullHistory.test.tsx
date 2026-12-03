import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';

vi.mock('../../../shared/api/firebase/auth', () => ({ auth: { currentUser: null } }));
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));

const getTransactions = vi.fn();
vi.mock('../../../shared/services/transactionRepo', () => ({
  transactionRepo: { getTransactions: (...a: unknown[]) => getTransactions(...a) },
}));

const toastError = vi.fn();
vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { error: (...a: unknown[]) => toastError(...a), success: vi.fn() }),
}));

const downloadCSV = vi.fn();
const generateMonthlyReportCSV = vi.fn(() => 'csv');
vi.mock('../../../utils/exportCSV', async (orig) => ({
  ...(await orig<typeof import('../../../utils/exportCSV')>()),
  downloadCSV: (...a: unknown[]) => downloadCSV(...a),
  generateMonthlyReportCSV: (...a: unknown[]) => generateMonthlyReportCSV(...(a as [])),
}));

import TransactionsManager from '../TransactionsManager';

const janela = [{ id: 'recente', description: 'x', value_cents: 100, type: 'saida', category: 'Outros', date: '2026-11-01' }] as unknown as Transaction[];

function renderManager() {
  return render(
    <TransactionsManager
      uid="uid-test"
      transactions={janela}
      loading={false}
      onEdit={vi.fn()}
      onDeleteRequest={vi.fn()}
      onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      categories={[]}
    />,
  );
}

describe('relatório mensal usa o histórico completo', () => {
  beforeEach(() => { getTransactions.mockReset(); downloadCSV.mockReset(); generateMonthlyReportCSV.mockClear(); toastError.mockReset(); });

  it('gera o CSV com todas as transações do usuário, não só a janela da tela', async () => {
    const historico = [...janela, { id: 'antiga', date: '2024-01-10' }] as unknown as Transaction[];
    getTransactions.mockResolvedValue(historico);
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Relatório mensal' }));
    fireEvent.click(screen.getByRole('button', { name: /Baixar CSV/ }));
    await waitFor(() => expect(downloadCSV).toHaveBeenCalledTimes(1));
    expect(getTransactions).toHaveBeenCalledWith('uid-test');
    expect((generateMonthlyReportCSV.mock.calls[0] as unknown[])[0]).toBe(historico);
  });

  it('se o histórico falhar, avisa e não baixa um relatório incompleto', async () => {
    getTransactions.mockRejectedValue(new Error('rede'));
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Relatório mensal' }));
    fireEvent.click(screen.getByRole('button', { name: /Baixar CSV/ }));
    await waitFor(() => expect(toastError).toHaveBeenCalledTimes(1));
    expect(downloadCSV).not.toHaveBeenCalled();
  });
});
