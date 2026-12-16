// Exportar CSV nunca gera arquivo errado ou só com cabeçalho: filtro que fica
// inválido com o diálogo aberto, filtro trocado durante a leitura do histórico
// completo e histórico completo sem resultado. Dados fictícios.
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

const loaded = Array.from({ length: 20 }, (_, i) => tx(i));
const older = tx(100, { description: 'Padaria fictícia antiga', date: '2026-03-02' });
const full = [...loaded, older];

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

async function search(term: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value: term } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}
const exportButton = () => screen.getByRole('button', { name: 'Exportar CSV' });
const csvRows = (call: number) => String(h.downloadCSV.mock.calls[call]![1]).trim().split('\n').slice(1);

beforeEach(() => {
  Object.values(h).forEach(fn => fn.mockReset());
  h.getTransactions.mockResolvedValue(full);
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

describe('Exportar CSV — sem arquivo errado ou vazio', () => {
  it('(a) filtro fica inválido com o diálogo aberto: o diálogo some e nada é baixado', async () => {
    renderManager();
    await search('Mercado fictício 1');
    fireEvent.click(exportButton());
    expect(screen.getByRole('dialog', { name: 'Escopo da exportação' })).toBeInTheDocument();

    await search('>abc');
    expect(screen.queryByRole('dialog', { name: 'Escopo da exportação' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /carregados \(parcial\)/ })).not.toBeInTheDocument();
    expect(exportButton()).toBeDisabled();
    fireEvent.click(exportButton());
    expect(h.downloadCSV).not.toHaveBeenCalled();
    expect(h.getTransactions).not.toHaveBeenCalled();
  });

  it('(a) filtro fica inválido durante a leitura do histórico: nada é baixado', async () => {
    let release!: (rows: Transaction[]) => void;
    h.getTransactions.mockReturnValueOnce(new Promise<Transaction[]>(r => { release = r; }));
    renderManager();
    await search('Padaria');
    fireEvent.click(exportButton());
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));

    await search('>abc');
    await act(async () => { release(full); });
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith(expect.stringContaining('O filtro mudou')));
    expect(h.downloadCSV).not.toHaveBeenCalled();
  });

  it('(b) filtro muda enquanto o histórico carrega: descarta a leitura e não gera arquivo', async () => {
    let release!: (rows: Transaction[]) => void;
    h.getTransactions.mockReturnValueOnce(new Promise<Transaction[]>(r => { release = r; }));
    renderManager();
    await search('Padaria');
    fireEvent.click(exportButton());
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    expect(screen.getByRole('button', { name: /Carregando histórico/ })).toBeDisabled();

    await search('Mercado fictício 1');
    await act(async () => { release(full); });
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith(expect.stringContaining('O filtro mudou')));
    expect(h.downloadCSV).not.toHaveBeenCalled();
    expect(h.toastSuccess).not.toHaveBeenCalled();

    // A nova exportação usa o filtro novo, só com o recorte certo.
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    const rows = csvRows(0);
    expect(rows).toHaveLength(11); // 1 e 10–19
    expect(rows.join('\n')).not.toContain('Padaria');
  });

  it('(c) histórico completo sem resultado: avisa e não baixa CSV só com cabeçalho', async () => {
    renderManager();
    await search('Inexistente fictício');
    fireEvent.click(exportButton());
    const partial = screen.getByRole('button', { name: 'Nenhum dos carregados tem este filtro' });
    expect(partial).toBeDisabled();
    fireEvent.click(partial);
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.toastError).toHaveBeenCalledWith(
      expect.stringContaining('Nenhum lançamento com este filtro em todo o histórico'),
    ));
    expect(h.downloadCSV).not.toHaveBeenCalled();
    expect(screen.getByRole('dialog', { name: 'Escopo da exportação' })).toBeInTheDocument();
  });

  it('sem histórico pendente e sem resultado: não baixa CSV vazio', async () => {
    renderManager({ hasMoreTransactions: false });
    await search('Inexistente fictício');
    fireEvent.click(exportButton());
    expect(h.downloadCSV).not.toHaveBeenCalled();
    expect(h.toastError).toHaveBeenCalledWith(expect.stringContaining('Nenhum arquivo foi gerado'));
  });

  it('consulta válida exporta só o recorte do histórico completo', async () => {
    renderManager();
    await search('Padaria');
    fireEvent.click(exportButton());
    fireEvent.click(screen.getByRole('button', { name: /Carregar todo o histórico e exportar/ }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    expect(h.downloadCSV.mock.calls[0]![0]).toMatch(/-completo\.csv$/);
    const rows = csvRows(0);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Padaria fictícia antiga');
  });

  it('relatório mensal continua usando o histórico completo', async () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Relatório mensal' }));
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '3' } });
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2026' } });
    fireEvent.click(screen.getByRole('button', { name: 'Baixar CSV' }));
    await waitFor(() => expect(h.downloadCSV).toHaveBeenCalledTimes(1));
    expect(h.downloadCSV.mock.calls[0]![0]).toBe('relatorio-2026-03.csv');
    expect(String(h.downloadCSV.mock.calls[0]![1])).toContain('Padaria fictícia antiga');
  });
});
