import { renderHook, act } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AppUser } from '../shared/auth/appUser';
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { useTransactionActions } from './useTransactionActions';

const { mockToastSuccess, mockToastError, mockToast } = vi.hoisted(() => ({
  mockToastSuccess: vi.fn(),
  mockToastError: vi.fn(),
  mockToast: vi.fn(),
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(mockToast, { success: mockToastSuccess, error: mockToastError }),
}));

describe('useTransactionActions', () => {
  const user = { uid: 'uid-1' } as AppUser;
  const baseTransaction = {
    id: 'tx-1',
    uid: 'uid-1',
    description: 'Compra original',
    value: 10,
    value_cents: 1000,
    schemaVersion: 2,
    type: 'saida',
    category: 'Outros',
    date: '2026-05-01',
    source: 'manual',
    createdAt: 1000,
    updatedAt: 1000,
    importHash: 'x'.repeat(64),
  } as Transaction;

  const setup = (transactionToEdit: Transaction | null = baseTransaction) => {
    const update = vi.fn().mockResolvedValue(undefined);
    const add = vi.fn().mockResolvedValue('tx-created');
    const remove = vi.fn().mockResolvedValue(undefined);
    const removeBatch = vi.fn().mockResolvedValue(undefined);
    const setTransactionToEdit = vi.fn();
    const setIsFormOpen = vi.fn();
    const setTransactionToDelete = vi.fn();

    const hook = renderHook(() => useTransactionActions({
      user,
      update,
      add,
      remove,
      removeBatch,
      transactionToEdit,
      setTransactionToEdit,
      setIsFormOpen,
      setTransactionToDelete,
    }));

    return {
      ...hook,
      update,
      add,
      remove,
      removeBatch,
      setTransactionToEdit,
      setIsFormOpen,
      setTransactionToDelete,
    };
  };

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('editar categoria envia ao hook apenas o campo alterado, sem value legado nem identificadores', async () => {
    const { result, update, add, setIsFormOpen, setTransactionToEdit } = setup();

    await act(async () => {
      await result.current.handleSaveTransaction({
        description: 'Compra original',
        value: 10,
        value_cents: 1000 as Centavos,
        schemaVersion: 2,
        type: 'saida',
        category: 'Lazer',
        date: '2026-05-01',
        id: 'tx-forged',
        uid: 'uid-forged',
        importHash: 'y'.repeat(64),
      });
    });

    expect(update).toHaveBeenCalledWith('tx-1', { category: 'Lazer' });
    expect(add).not.toHaveBeenCalled();
    expect(setIsFormOpen).toHaveBeenCalledWith(false);
    expect(setTransactionToEdit).toHaveBeenCalledWith(null);
    expect(mockToast).toHaveBeenCalledWith('Alteração aguardando sincronização.');
  });

  it('não confirma lançamento nem fecha o formulário quando o servidor rejeita', async () => {
    const { result, add, setIsFormOpen } = setup(null);
    add.mockRejectedValueOnce(new Error('payload interno de teste'));
    await expect(result.current.handleSaveTransaction({ description: 'Despesa de teste' })).rejects.toThrow();
    expect(mockToastSuccess).not.toHaveBeenCalled();
    expect(setIsFormOpen).not.toHaveBeenCalled();
  });

  it('soft-delete real chama remove pelo id selecionado', async () => {
    const { result, remove, setTransactionToDelete } = setup();

    await act(async () => {
      await result.current.confirmDelete(baseTransaction);
    });

    expect(setTransactionToDelete).toHaveBeenCalledWith(null);
    expect(remove).toHaveBeenCalledWith('tx-1', expect.any(Function));
  });

  it('confirmDelete com transactionToDelete null retorna sem chamar remove', async () => {
    const { result, remove } = setup(null);

    await act(async () => {
      await result.current.confirmDelete(null);
    });

    expect(remove).not.toHaveBeenCalled();
  });

  it('confirmDelete propaga erro com toast.error quando remove rejeita', async () => {
    const { result, remove } = setup();
    remove.mockRejectedValueOnce(Object.assign(new Error('net err'), { code: 'unavailable' }));

    await act(async () => {
      await result.current.confirmDelete(baseTransaction);
    });

    expect(mockToastError).toHaveBeenCalled();
  });

  it('handleBatchDelete com ids vazios retorna sem chamar removeBatch', async () => {
    const { result, removeBatch } = setup();

    await act(async () => {
      await result.current.handleBatchDelete([]);
    });

    expect(removeBatch).not.toHaveBeenCalled();
  });

  it('handleBatchDelete com ids válidos chama removeBatch e toast.success', async () => {
    const { result, removeBatch } = setup();

    await act(async () => {
      await result.current.handleBatchDelete(['tx-1', 'tx-2']);
    });

    expect(removeBatch).toHaveBeenCalledWith(['tx-1', 'tx-2'], expect.any(Function));
    // Ainda na fila: nada de dizer que excluiu antes de o banco confirmar.
    expect(mockToastSuccess).not.toHaveBeenCalled();
    removeBatch.mock.calls[0]![1]!();
    expect(mockToastSuccess).toHaveBeenCalledWith('2 lançamentos excluídos.');
  });

  it('handleBatchDelete propaga erro com toast.error quando removeBatch rejeita', async () => {
    const { result, removeBatch } = setup();
    removeBatch.mockRejectedValueOnce(Object.assign(new Error('batch err'), { code: 'unavailable' }));

    await act(async () => {
      await result.current.handleBatchDelete(['tx-1']);
    });

    expect(mockToastError).toHaveBeenCalled();
  });
});
