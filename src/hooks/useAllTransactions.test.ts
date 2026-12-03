import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const getTransactions = vi.fn();
vi.mock('../shared/services/transactionRepo', () => ({
  transactionRepo: { getTransactions: (...a: unknown[]) => getTransactions(...a) },
}));

import { useAllTransactions } from './useAllTransactions';

describe('useAllTransactions', () => {
  beforeEach(() => getTransactions.mockReset());

  it('carrega o histórico completo do usuário', async () => {
    getTransactions.mockResolvedValue([{ id: 'a' }, { id: 'b' }]);
    const { result } = renderHook(() => useAllTransactions('u1'));
    expect(result.current.loading).toBe(true);
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(getTransactions).toHaveBeenCalledWith('u1');
    expect(result.current.transactions).toHaveLength(2);
    expect(result.current.error).toBe(false);
  });

  it('sem uid não consulta nada', () => {
    const { result } = renderHook(() => useAllTransactions(''));
    expect(getTransactions).not.toHaveBeenCalled();
    expect(result.current.loading).toBe(false);
  });

  it('falha vira erro e reload tenta de novo', async () => {
    getTransactions.mockRejectedValueOnce(new Error('rede')).mockResolvedValueOnce([{ id: 'a' }]);
    const { result } = renderHook(() => useAllTransactions('u1'));
    await waitFor(() => expect(result.current.error).toBe(true));
    act(() => result.current.reload());
    await waitFor(() => expect(result.current.transactions).toHaveLength(1));
    expect(result.current.error).toBe(false);
  });
});
