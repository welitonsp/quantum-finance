import { act, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { Toaster } from 'react-hot-toast';
import type { Transaction } from '../shared/types/transaction';
import { useCategoryChanges } from './useCategoryChanges';

const tx = { id: 'tx-1', description: 'LOJA FICTICIA', type: 'saida', category: 'Diversos', date: '2026-12-10', value_cents: 1000 } as unknown as Transaction;
const deps = {
  transactionToEdit: tx as Transaction | null,
  handleSaveTransaction: vi.fn(), categoryRules: [], addRule: vi.fn(), removeRule: vi.fn(),
  bulkUpdateTransactions: vi.fn(), undoLastBulkUpdate: vi.fn(),
};
const open = () => renderHook(() => useCategoryChanges(deps as unknown as Parameters<typeof useCategoryChanges>[0])).result;

beforeEach(() => {
  for (const fn of [deps.handleSaveTransaction, deps.addRule, deps.removeRule, deps.bulkUpdateTransactions, deps.undoLastBulkUpdate]) {
    fn.mockReset().mockResolvedValue(undefined);
  }
  deps.bulkUpdateTransactions.mockResolvedValue([]);
  deps.undoLastBulkUpdate.mockResolvedValue([]);
});

describe('useCategoryChanges', () => {
  it('oferece a regra só depois de salvar uma categoria nova', async () => {
    const result = open();
    await act(() => result.current.saveTransaction({ category: 'Lazer' }));
    expect(deps.handleSaveTransaction).toHaveBeenCalledWith({ category: 'Lazer' });
    expect(result.current.ruleOffer).toMatchObject({ category: 'Lazer' });
    expect(deps.addRule).not.toHaveBeenCalled();
  });

  it('em Cartões, cria regra só quando a pessoa marca', async () => {
    const result = open();
    await act(() => result.current.changeCardCategory({ tx, ids: ['tx-1'], category: 'Lazer', always: false }));
    expect(deps.bulkUpdateTransactions).toHaveBeenCalledWith(['tx-1'], { category: 'Lazer' });
    expect(deps.addRule).not.toHaveBeenCalled();
    await act(() => result.current.changeCardCategory({ tx, ids: ['tx-1'], category: 'Lazer', always: true }));
    expect(deps.addRule).toHaveBeenCalledWith(expect.any(String), 'Lazer');
  });

  it('o aviso da troca desfaz a mudança', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    render(<Toaster />);
    const result = open();
    await act(() => result.current.changeCardCategory({ tx, ids: ['tx-1', 'tx-2'], category: 'Moradia', always: false }));
    expect(await screen.findByText(/2 compras/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'Desfazer' }).pop()!);
    await waitFor(() => expect(deps.undoLastBulkUpdate).toHaveBeenCalledOnce());
    vi.unstubAllGlobals();
  });

  it('se os lançamentos antigos não mudarem, diz que a regra ficou', async () => {
    deps.bulkUpdateTransactions.mockRejectedValue(new Error('x'));
    const result = open();
    await expect(result.current.confirmRuleFromEdit({ keyword: 'loja', category: 'Lazer', ruleExists: false, replaceRuleIds: ['velha'], applyToIds: ['tx-1'] }))
      .rejects.toThrow('A regra foi criada, mas');
    expect(deps.removeRule).toHaveBeenCalledWith('velha');
  });
});
