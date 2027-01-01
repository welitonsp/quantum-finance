import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShoppingPage from '../ShoppingPage';

const { createList, recordObservations } = vi.hoisted(() => ({
  createList: vi.fn(),
  recordObservations: vi.fn(),
}));

vi.mock('../hooks/useShoppingLists', () => ({
  useShoppingLists: () => ({ lists: [], loading: false, createList }),
}));
vi.mock('../hooks/usePriceObservations', () => ({
  usePriceObservations: () => ({ observations: [], recordObservations }),
}));
vi.mock('../hooks/useNfceTributos', () => ({
  useNfceTributos: () => ({ resumoMensal: [] }),
}));
vi.mock('../hooks/useNfceNotas', () => ({
  useNfceNotas: () => ({ notas: [], chaves: new Set(), noLimite: false, guardar: vi.fn(), excluir: vi.fn() }),
}));
vi.mock('../../../hooks/useBudgets', () => ({
  currentMonthStr: () => '2026-12',
  useBudgets: () => ({ budgets: [], insights: [], loading: false, addBudget: vi.fn(), updateBudget: vi.fn() }),
}));
vi.mock('../components/ShoppingListView', () => ({ default: () => null }));
vi.mock('../components/PriceHistoryPanel', () => ({ default: () => null }));
vi.mock('../components/NfceImportPanel', () => ({ default: () => null }));
vi.mock('../components/PriceIntelligencePanel', () => ({ default: () => null }));
vi.mock('../components/ShoppingRadarCard', () => ({ default: () => null }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.clearAllMocks();
});

function createShoppingList(scheduledDate: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
  createList.mockResolvedValue('lista-ficticia');

  render(<ShoppingPage uid="pessoa-ficticia" />);
  fireEvent.click(screen.getByRole('button', { name: 'Nova lista' }));
  fireEvent.change(screen.getByPlaceholderText('Ex: Mercado semanal'), { target: { value: 'Lista fictícia' } });
  fireEvent.change(screen.getByLabelText('Data planejada'), { target: { value: scheduledDate } });
  fireEvent.change(screen.getByPlaceholderText('Nome do produto *'), { target: { value: 'Produto fictício' } });
  fireEvent.change(screen.getByPlaceholderText('Loja'), { target: { value: 'Loja fictícia' } });
  fireEvent.change(screen.getByPlaceholderText('R$ unit.'), { target: { value: '12,34' } });
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar à lista' }));
  fireEvent.click(screen.getByRole('button', { name: 'Criar lista' }));
}

describe('preço estimado da lista', () => {
  it('fica só na lista e não vira preço pago, com ou sem data e loja', async () => {
    createShoppingList('2026-12-18');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Criar lista' })).toBeNull());
    expect(createList).toHaveBeenCalledTimes(1);
    expect(createList).toHaveBeenCalledWith({
      id: expect.any(String), name: 'Lista fictícia', scheduledDate: '2026-12-18',
      items: [expect.objectContaining({ store: 'Loja fictícia', estimatedUnitPriceCents: 1234 })],
    });
    expect(recordObservations).not.toHaveBeenCalled();
  });

  it('falhou ao salvar: tentar de novo é a mesma lista', async () => {
    createList.mockRejectedValueOnce(new Error('sem rede'));
    createShoppingList('2026-12-18');
    await screen.findByText(/Erro ao salvar lista/);
    fireEvent.click(screen.getByRole('button', { name: 'Criar lista' }));
    await waitFor(() => expect(createList).toHaveBeenCalledTimes(2));
    expect(createList.mock.calls[1]?.[0].id).toBe(createList.mock.calls[0]?.[0].id);
  });
});
