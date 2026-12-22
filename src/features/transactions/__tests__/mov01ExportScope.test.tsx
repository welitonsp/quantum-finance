// MOV01 — 501 lançamentos com DEMAE só na segunda página (não carregada).
// Busca, exportação filtrada e relatório mensal informam o recorte e nunca
// exportam itens de outro filtro. Dados fictícios.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

const h = vi.hoisted(() => ({
  getTransactions: vi.fn(),
  downloadCSV: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
}));

vi.mock('../../../shared/api/firebase/auth', () => ({ auth: { currentUser: null } }));
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../../shared/services/transactionRepo', () => ({ transactionRepo: { getTransactions: h.getTransactions } }));
vi.mock('../../../utils/exportCSV', async (orig) => ({
  ...(await orig<typeof import('../../../utils/exportCSV')>()),
  downloadCSV: h.downloadCSV,
}));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: h.toastSuccess, error: h.toastError }) }));

import TransactionsManager from '../TransactionsManager';

const cents = (v: number) => v as Centavos;
const tx = (i: number, over: Partial<Transaction> = {}): Transaction => ({
  id: `t${i}`, description: `Mercado fictício ${i}`, value_cents: cents(1000 + i), schemaVersion: 2,
  type: 'saida', category: 'Alimentação', date: '2026-10-15', ...over,
}) as Transaction;

// Página 1 (carregada): 500 lançamentos de out/2026, sem DEMAE.
const loaded = Array.from({ length: 500 }, (_, i) => tx(i));
// Página 2 (só no histórico completo): DEMAE em mai/2026 + um item de outra categoria com o mesmo termo.
const demae = tx(500, { description: 'Conta DEMAE fictícia', category: 'Moradia', value_cents: cents(15_232), date: '2026-05-20' });
const otherFilter = tx(501, { description: 'Reembolso DEMAE fictício', category: 'Outros', type: 'entrada', value_cents: cents(777), date: '2026-05-21' });
const full = [...loaded, demae, otherFilter];

function renderManager(extra: Record<string, unknown> = {}) {
  return render(
    <TransactionsManager
      uid="uid-ficticio" transactions={loaded} loading={false}
      onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      categories={[]} hasMoreTransactions loadMoreTransactions={vi.fn().mockResolvedValue(undefined)}
      {...extra}
    />,
  );
}

const search = (term: string) => {
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value: term } });
};
const csvRows = (call: number) => String(h.downloadCSV.mock.calls[call]![1]).trim().split('\n').slice(1);

beforeEach(() => {
  Object.values(h).forEach(fn => fn.mockReset());
  h.getTransactions.mockResolvedValue(full);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

describe('MOV01 — recorte de Movimentações com histórico parcial', () => {
  it('busca sem resultado nos carregados avisa que há movimentações anteriores', async () => {
    renderManager();
    search('DEMAE');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(await screen.findByText(/Nada encontrado nos 500 lançamentos carregados/)).toBeInTheDocument();
    expect(screen.queryByText('Conta DEMAE fictícia')).not.toBeInTheDocument();
  });

  it('exportar informa recorte e quantidade antes de baixar', async () => {
    renderManager();
    search('DEMAE');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    const dialog = screen.getByRole('dialog', { name: 'Escopo da exportação' });
    expect(dialog).toHaveTextContent('500 lançamento(s)');
    expect(dialog).toHaveTextContent('encontrou 0');
    expect(h.downloadCSV).not.toHaveBeenCalled();
    expect(h.getTransactions).not.toHaveBeenCalled();
  });

  it('CSV parcial: baixa só os carregados, com nome que indica parcial', async () => {
    renderManager();
    search('Mercado fictício 49');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.click(screen.getByRole('button', { name: /carregados \(parcial\)/ }));
    expect(h.downloadCSV.mock.calls[0]![0]).toMatch(/-parcial\.csv$/);
    expect(csvRows(0)).toHaveLength(11); // 49 e 490–499
  });

  it('histórico completo com o mesmo filtro: traz o DEMAE da segunda página e nada de outro filtro', async () => {
    renderManager();
    search('DEMAE');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    expect(h.downloadCSV.mock.calls[0]![0]).toMatch(/-completo\.csv$/);
    const rows = csvRows(0);
    expect(rows).toHaveLength(2);
    expect(rows.join('\n')).toContain('Conta DEMAE fictícia');
    expect(h.toastSuccess).toHaveBeenCalledWith(expect.stringContaining('2 lançamento(s)'));
  });

  it('categoria filtrada no servidor também vale para o histórico completo', async () => {
    renderManager({ serverCategoryFilter: 'Moradia', onServerCategoryFilter: vi.fn() });
    search('DEMAE');
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    const rows = csvRows(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Conta DEMAE fictícia');
    expect(rows[0]).not.toContain('Reembolso');
  });

  it('falha ao carregar o histórico não gera arquivo', async () => {
    h.getTransactions.mockRejectedValueOnce(new Error('rede'));
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith(expect.stringContaining('Nenhum arquivo foi gerado')));
    expect(h.downloadCSV).not.toHaveBeenCalled();
  });

  it('sem páginas pendentes, exporta direto o que está na tela', () => {
    renderManager({ hasMoreTransactions: false });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    expect(screen.queryByRole('dialog', { name: 'Escopo da exportação' })).not.toBeInTheDocument();
    expect(h.downloadCSV).toHaveBeenCalledTimes(1);
    expect(csvRows(0)).toHaveLength(500);
  });

  it('relatório mensal de maio usa o histórico completo e inclui o DEMAE da segunda página', async () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Relatório mensal' }));
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '5' } });
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Baixar CSV' }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    expect(h.getTransactions).toHaveBeenCalledWith('uid-ficticio');
    expect(String(h.downloadCSV.mock.calls[0]![1])).toContain('Conta DEMAE fictícia');
  });

  it('recorte de período da tela vale para o histórico completo (MOV01)', async () => {
    // A tela está em out/2026: o histórico completo não pode trazer maio.
    renderManager({ fullHistoryScope: (t: Transaction) => String(t.date).startsWith('2026-10') });
    fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    const rows = csvRows(0);
    expect(rows).toHaveLength(500);
    expect(rows.join('\n')).not.toContain('DEMAE');
  });
});

it('MOV01: 501 registros, apenas DEMAE na página seguinte, seleção e CSV coincidem', async () => {
  const records = [...loaded, demae];
  h.getTransactions.mockResolvedValue(records);
  const view = renderManager();
  search('DEMAE');
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  expect(screen.queryByText('Conta DEMAE fictícia')).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
  fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
  await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
  expect(csvRows(0)).toHaveLength(1);
  expect(csvRows(0)[0]).toContain('Conta DEMAE fictícia');
  view.unmount();
  renderManager({ transactions: records, hasMoreTransactions: false });
  search('DEMAE');
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
  fireEvent.click(screen.getByRole('button', { name: 'Marcar todos os resultados' }));
  expect(screen.getByRole('button', { name: /^Apagar 1$/ })).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Desmarcar movimentação Conta DEMAE fictícia' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Exportar CSV' }));
  await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(2));
  expect(csvRows(1)).toEqual(csvRows(0));
});
