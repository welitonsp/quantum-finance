import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShoppingPage from '../ShoppingPage';

const { deleteList } = vi.hoisted(() => ({ deleteList: vi.fn(() => Promise.resolve()) }));
vi.mock('../hooks/useShoppingLists', () => ({
  useShoppingLists: () => ({
    lists: [{ id: 'l1', name: 'Semana', status: 'open', items: [], estimatedTotalCents: 1000 }],
    loading: false, deleteList,
  }),
}));
vi.mock('../hooks/usePriceObservations', () => ({ usePriceObservations: () => ({ observations: [] }) }));
vi.mock('../hooks/useNfceTributos', () => ({ useNfceTributos: () => ({ resumoMensal: [] }) }));
vi.mock('../hooks/useNfceNotas', () => ({
  useNfceNotas: () => ({ notas: [], chaves: new Set(), noLimite: false, guardar: vi.fn(), excluir: vi.fn() }),
}));
vi.mock('../../../hooks/useBudgets', () => ({
  currentMonthStr: () => '2026-12',
  useBudgets: () => ({ budgets: [], insights: [], loading: false, addBudget: vi.fn(), updateBudget: vi.fn() }),
}));
vi.mock('../components/ShoppingListView', () => ({ default: () => <p>Lista aberta</p> }));
vi.mock('../components/ShoppingRadarCard', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => vi.restoreAllMocks());

describe('ShoppingPage — abrir e excluir lista', () => {
  it('excluir tem nome, fica fora do botão de abrir e não abre a lista', () => {
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    render(<ShoppingPage uid="u1" />);
    const abrir = screen.getByRole('button', { name: 'Abrir lista Semana' });
    const excluir = screen.getByRole('button', { name: 'Excluir lista Semana' });
    expect(abrir).not.toContainElement(excluir);
    fireEvent.click(excluir);
    expect(deleteList).toHaveBeenCalledWith('l1');
    expect(screen.queryByText('Lista aberta')).not.toBeInTheDocument();
    fireEvent.click(abrir);
    expect(screen.getByText('Lista aberta')).toBeInTheDocument();
  });
});
