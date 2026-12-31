// Mudança em lote: parar no meio, desfazer e o abatimento na dívida. Dados fictícios.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../../hooks/useDebts';
import type { Transaction } from '../../../shared/types/transaction';
import type { UserCategory } from '../../../shared/schemas/categorySchemas';
import { PartialBatchError } from '../../../shared/lib/partialBatch';

const m = vi.hoisted(() => ({
  link: vi.fn(),
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(() => 'carregando'), dismiss: vi.fn() }),
}));
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../debts/DebtLinkField', async original => ({ ...await original<typeof import('../../debts/DebtLinkField')>(), linkPaymentsAndNotify: m.link }));
vi.mock('react-hot-toast', () => ({ default: m.toast }));

import TransactionsManager from '../TransactionsManager';

const ROWS = ['a', 'b'].map(id => ({
  id, description: `Pix ${id}`, type: 'saida', category: 'Diversos', date: '2026-12-01', value_cents: 25_000, schemaVersion: 2,
}) as unknown as Transaction);
const DEBT = {
  id: 'd1', uid: 'u', name: 'Empréstimo Fulana', creditor: 'Fulana', totalCents: 100_000, remainingCents: 100_000, interestRate: 0,
  installments: 4, paidInstallments: 0, dueDayOfMonth: 10, startDate: '2026-01-10', category: 'emprestimo', active: true, createdAt: '', updatedAt: '',
} as unknown as Debt;

const CATEGORIES = [{
  id: 'e', uid: 'u', name: 'Energia', normalizedName: 'energia', type: 'saida', color: '#64748b', icon: '•', isDefault: false, isActive: true,
}] as unknown as UserCategory[];

const lastNotice = () => {
  const content = m.toast.mock.lastCall![0] as (t: { id: string }) => React.ReactElement;
  return render(content({ id: 'aviso' }));
};
type Bulk = () => Promise<readonly string[] | void>;
async function apply(onBulkUpdate: Bulk, undo: Bulk, withDebt: boolean) {
  render(<TransactionsManager uid="u" transactions={ROWS} loading={false} onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn()}
    onBulkUpdate={onBulkUpdate} undoLastBulkUpdate={undo} categories={CATEGORIES} debts={[DEBT]} />);
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value: 'pix' } });
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todos os resultados' }));
  fireEvent.click(screen.getByRole('button', { name: /Re-categorizar/ }));
  if (withDebt) fireEvent.change(screen.getByRole('option', { name: /Empréstimo Fulana/ }).closest('select')!, { target: { value: 'd1' } });
  fireEvent.click(screen.getByRole('button', { name: /^Aplicar/ }));
  await waitFor(() => expect(m.toast).toHaveBeenCalled());
}

beforeEach(() => { vi.clearAllMocks(); });

describe('mudança em lote', () => {
  it('desfazer a categoria não mexe na dívida sozinho: oferece, e só o toque desfaz', async () => {
    const receipt = { debtName: DEBT.name, isOpen: () => true, dismissNotice: vi.fn(), undo: vi.fn().mockResolvedValue(undefined) };
    m.link.mockResolvedValue(receipt);
    const undo = vi.fn().mockResolvedValue(undefined);
    await apply(vi.fn().mockResolvedValue(undefined), undo, true);
    lastNotice();
    fireEvent.click(screen.getByRole('button', { name: 'DESFAZER' }));
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(receipt.undo).not.toHaveBeenCalled();
    lastNotice();
    expect(screen.getByText('A categoria voltou. O pagamento continua abatido em Empréstimo Fulana.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer na dívida' }));
    expect(receipt.undo).toHaveBeenCalledTimes(1);
  });

  it('sem abatimento em aberto, só confirma', async () => {
    m.link.mockResolvedValue(null);
    await apply(vi.fn().mockResolvedValue(undefined), vi.fn().mockResolvedValue(undefined), true);
    lastNotice();
    fireEvent.click(screen.getByRole('button', { name: 'DESFAZER' }));
    await waitFor(() => expect(m.toast.success).toHaveBeenCalledWith('Alterações desfeitas.', { id: 'carregando' }));
  });

  it('parou no meio: diz quantos entraram, não toca na dívida e mantém marcado o que faltou', async () => {
    await apply(vi.fn().mockRejectedValue(new PartialBatchError('x', ['a'])), vi.fn(), true);
    expect(m.link).not.toHaveBeenCalled();
    lastNotice();
    expect(screen.getByText(/entrou em 1 de 2 lançamentos\. Os que faltaram seguem marcados\. A dívida não mudou/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Apagar 1' })).toBeInTheDocument();
  });

  it('lançamento já excluído em outro lugar não conta nem abate dívida', async () => {
    m.link.mockResolvedValue(null);
    await apply(vi.fn().mockResolvedValue(['a']), vi.fn(), true);
    expect(m.link.mock.lastCall![2]).toEqual([expect.objectContaining({ id: 'b' })]);
    lastNotice();
    expect(screen.getByText(/1 já tinha sido excluída/)).toHaveTextContent('1 transações → Energia · 1 já tinha sido excluída');
  });

  it('desfazer diz o que ficou como está porque mudou depois', async () => {
    await apply(vi.fn().mockResolvedValue([]), vi.fn().mockResolvedValue(['a']), false);
    lastNotice();
    fireEvent.click(screen.getByRole('button', { name: 'DESFAZER' }));
    await waitFor(() => expect(m.toast.success).toHaveBeenCalledWith(
      'A categoria voltou em 1 de 2 lançamentos. 1 mudou depois ou foi excluído e ficou como está.', { id: 'carregando' }));
  });

  it('desfazer falhou: oferece tentar de novo', async () => {
    const undo = vi.fn().mockRejectedValueOnce(new PartialBatchError('x', ['a'])).mockResolvedValue(undefined);
    await apply(vi.fn().mockResolvedValue(undefined), undo, false);
    lastNotice();
    fireEvent.click(screen.getByRole('button', { name: 'DESFAZER' }));
    await waitFor(() => expect(m.toast).toHaveBeenCalledTimes(2));
    lastNotice();
    expect(screen.getByText('A categoria voltou em 1 de 2 lançamentos.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await waitFor(() => expect(undo).toHaveBeenCalledTimes(2));
  });
});
