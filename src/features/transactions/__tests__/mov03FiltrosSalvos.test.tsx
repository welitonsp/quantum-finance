// Filtros salvos, por conta: os sem texto, valor ou pessoa ficam no aparelho. Dados fictícios.
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../../shared/services/transactionRepo', () => ({ transactionRepo: { getTransactions: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import TransactionsManager from '../TransactionsManager';
import { readSavedFilters } from '../savedFiltersStore';

const tx = (id: string, cents: number, over: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-12-05', description: `Lançamento ${id}`, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', ...over,
}) as Transaction;
const lista = [tx('a', 25_000), tx('b', 8_000), tx('c', 120_000, { type: 'entrada' })];

const props = (uid: string) => ({
  transactions: lista, loading: false, uid, categories: [],
  onEdit: vi.fn(), onDeleteRequest: vi.fn(), onBatchDelete: vi.fn().mockResolvedValue(undefined),
});

async function typeSearch(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}
const salvar = () => screen.queryByRole('button', { name: /^Salvar este filtro/ });
const contador = (n: number) => within(screen.getByRole('region', { name: /^(Resumo do período|Resultado do filtro)$/ })).getByText((_, el) =>
  el?.tagName === 'SPAN' && el.textContent === `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`);

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  localStorage.clear();
  sessionStorage.clear();
});
afterEach(() => { vi.useRealTimers(); });

describe('Movimentações — filtros salvos', () => {
  it('sem filtro não oferece salvar', () => {
    render(<TransactionsManager {...props('u1')} />);
    expect(salvar()).not.toBeInTheDocument();
  });

  it('salva, limpa e volta a usar o filtro com um toque', async () => {
    render(<TransactionsManager {...props('u1')} />);
    await typeSearch('250,00');
    fireEvent.click(salvar()!);
    const lista = screen.getByRole('list', { name: 'Filtros salvos' });
    expect(within(lista).getByRole('button', { name: 'Usar filtro salvo: "250,00"' })).toBeInTheDocument();
    expect(salvar()).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(contador(3)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Usar filtro salvo: "250,00"' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(contador(1)).toBeInTheDocument();
    expect(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' })).toHaveValue('250,00');
  });

  it('guarda o tipo junto com a busca', async () => {
    render(<TransactionsManager {...props('u1')} />);
    fireEvent.click(within(screen.getByRole('group', { name: 'Tipo de movimentação' })).getByRole('button', { name: /Entradas/ }));
    await typeSearch('>100');
    fireEvent.click(salvar()!);
    fireEvent.click(screen.getByRole('button', { name: 'Limpar todos os filtros' }));
    fireEvent.click(screen.getByRole('button', { name: /^Usar filtro salvo:/ }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(contador(1)).toBeInTheDocument();
    expect(screen.getByText('Lançamento c')).toBeInTheDocument();
  });

  it('remove um filtro salvo', async () => {
    render(<TransactionsManager {...props('u1')} />);
    await typeSearch('80,00');
    fireEvent.click(salvar()!);
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro salvo: "80,00"' }));
    expect(screen.queryByRole('list', { name: 'Filtros salvos' })).not.toBeInTheDocument();
  });

  it('guarda no máximo 5 e tira o mais antigo', async () => {
    render(<TransactionsManager {...props('u1')} />);
    for (const v of ['1,00', '2,00', '3,00', '4,00', '5,00', '6,00']) {
      await typeSearch(v);
      fireEvent.click(salvar()!);
    }
    const itens = within(screen.getByRole('list', { name: 'Filtros salvos' })).getAllByRole('listitem');
    expect(itens).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Usar filtro salvo: "1,00"' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Usar filtro salvo: "6,00"' })).toBeInTheDocument();
  });

  const entradas = () => fireEvent.click(within(screen.getByRole('group', { name: 'Tipo de movimentação' })).getByRole('button', { name: /Entradas/ }));

  it('reabrir o app traz o filtro de volta, e outra conta não o vê', async () => {
    const first = render(<TransactionsManager {...props('u1')} />);
    entradas();
    expect(salvar()).toHaveTextContent('Salvar este filtro');
    expect(salvar()).not.toHaveTextContent('até fechar');
    fireEvent.click(salvar()!);
    first.unmount();
    const other = render(<TransactionsManager {...props('u2')} />);
    expect(screen.queryByRole('list', { name: 'Filtros salvos' })).not.toBeInTheDocument();
    other.unmount();
    render(<TransactionsManager {...props('u1')} />);
    fireEvent.click(screen.getByRole('button', { name: 'Usar filtro salvo: ↑ Entradas' }));
    expect(contador(1)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Remover filtro salvo: ↑ Entradas' }));
    expect(localStorage.length).toBe(0);
  });

  it('gravação adulterada ou com texto é ignorada na leitura', () => {
    const base = { search: '', filterType: 'entrada', filterCat: '', dateFrom: '', dateTo: '', valueMin: '', valueMax: '', filterOrigin: '',
      filterReconciliationStatus: 'all', filterRisk: 'all', filterWhere: '', filterPerson: '', filterPayWay: '' };
    localStorage.setItem('qf:movimentacoes:filtros:u1', JSON.stringify([
      { id: '1', filters: { ...base, search: 'loja' } }, { id: '2', filters: { ...base, filterType: 'x' } }, { id: '3', filters: base },
    ]));
    expect(readSavedFilters('u1').map(f => f.id)).toEqual(['3']);
    localStorage.setItem('qf:movimentacoes:filtros:u1', '{quebrado');
    expect(readSavedFilters('u1')).toEqual([]);
  });

  it('filtro com texto ou valor avisa que é só da sessão e não grava nada no navegador', async () => {
    render(<TransactionsManager {...props('u1')} />);
    await typeSearch('250,00');
    expect(salvar()).toHaveTextContent('Salvar este filtro até fechar o app');
    fireEvent.click(salvar()!);
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('trocar de conta esconde os filtros da conta anterior', async () => {
    const { rerender } = render(<TransactionsManager {...props('u1')} />);
    await typeSearch('250,00');
    fireEvent.click(salvar()!);
    rerender(<TransactionsManager {...props('u2')} />);
    expect(screen.queryByRole('list', { name: 'Filtros salvos' })).not.toBeInTheDocument();
  });

  it('filtro inválido não pode ser salvo', async () => {
    render(<TransactionsManager {...props('u1')} />);
    await typeSearch('>abc');
    expect(salvar()).not.toBeInTheDocument();
  });
});
