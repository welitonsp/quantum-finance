import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import ShoppingPage from '../ShoppingPage';

const { createList, addItem, addObservation } = vi.hoisted(() => ({
  createList: vi.fn(),
  addItem: vi.fn(),
  addObservation: vi.fn(),
}));

vi.mock('../hooks/useShoppingLists', () => ({
  useShoppingLists: () => ({ lists: [], loading: false, createList, addItem }),
}));
vi.mock('../hooks/usePriceObservations', () => ({
  usePriceObservations: () => ({ observations: [], addObservation }),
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

function createShoppingList(scheduledDate?: string, store = 'Loja fictícia') {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
  createList.mockResolvedValue('lista-ficticia');
  addItem.mockResolvedValue('item-ficticio');
  addObservation.mockResolvedValue('observacao-ficticia');

  render(<ShoppingPage uid="pessoa-ficticia" />);
  fireEvent.click(screen.getByRole('button', { name: 'Nova lista' }));
  fireEvent.change(screen.getByPlaceholderText('Ex: Mercado semanal'), { target: { value: 'Lista fictícia' } });
  if (scheduledDate) {
    fireEvent.change(screen.getByLabelText('Data planejada'), { target: { value: scheduledDate } });
  }
  fireEvent.change(screen.getByPlaceholderText('Nome do produto *'), { target: { value: 'Produto fictício' } });
  fireEvent.change(screen.getByPlaceholderText('Loja'), { target: { value: store } });
  fireEvent.change(screen.getByPlaceholderText('R$ unit.'), { target: { value: '12,34' } });
  fireEvent.click(screen.getByRole('button', { name: 'Adicionar à lista' }));
  fireEvent.click(screen.getByRole('button', { name: 'Criar lista' }));
}

describe('data civil da observação de preço da lista', () => {
  it('envia o dia local, o valor e a lista de origem quando não há agendamento', async () => {
    createShoppingList();
    await waitFor(() => expect(addObservation).toHaveBeenCalledWith(expect.objectContaining({
      observedAt: '2026-12-10',
      unitPriceCents: 1234,
      sourceListId: 'lista-ficticia',
    })));
    expect(createList).toHaveBeenCalledWith('Lista fictícia', undefined);
  });

  it('preserva a data agendada explicitamente', async () => {
    createShoppingList('2026-12-18');
    await waitFor(() => expect(addObservation).toHaveBeenCalledWith(expect.objectContaining({
      observedAt: '2026-12-18',
      unitPriceCents: 1234,
      sourceListId: 'lista-ficticia',
    })));
    expect(createList).toHaveBeenCalledWith('Lista fictícia', '2026-12-18');
  });

  it('não registra uma observação de preço para um item sem loja', async () => {
    createShoppingList(undefined, '');
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Criar lista' })).toBeNull());
    expect(addItem).toHaveBeenCalledTimes(1);
    expect(addObservation).not.toHaveBeenCalled();
  });
});
