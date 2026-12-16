// MOV03 lote 2: com mais histórico no servidor, o filtro oferece procurar no
// histórico inteiro, com o mesmo filtro e sem o período da tela. Dados fictícios.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

const getTransactions = vi.fn();
vi.mock('../../../shared/api/firebase/auth', () => ({ auth: { currentUser: null } }));
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../../shared/services/transactionRepo', () => ({
  transactionRepo: { getTransactions: (...a: unknown[]) => getTransactions(...a) },
}));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import HistoryPage from '../../../components/HistoryPage';

const tx = (id: string, date: string, cents: number, over: Partial<Transaction> = {}): Transaction => ({
  id, date, description: `Lançamento ${id}`, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', ...over,
}) as Transaction;

const carregados = [tx('dez-a', '2026-12-02', 4_990), tx('out-250', '2026-10-05', 25_000)];
// Só no servidor: dois de R$ 250,00 em 2025 e um de R$ 80,00.
const historico = [
  ...carregados,
  tx('antigo-250', '2025-03-10', 25_000),
  tx('antigo-250b', '2025-01-02', -25_000, { description: 'Aluguel garagem' }),
  tx('antigo-80', '2025-02-01', 8_000),
];

function renderPage(onEdit = vi.fn()) {
  render(
    <HistoryPage
      transactions={carregados.slice(0, 1)}
      allTransactions={carregados}
      currentMonth={12}
      currentYear={2026}
      loading={false}
      uid="u-teste"
      hasMoreTransactions
      onEdit={onEdit}
      onDeleteRequest={vi.fn()}
      onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      categories={[]}
    />,
  );
  return onEdit;
}

async function typeSearch(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}
const botao = () => screen.queryByRole('button', { name: 'Procurar em todo o histórico' });

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  getTransactions.mockReset().mockResolvedValue(historico);
});
afterEach(() => { vi.useRealTimers(); });

describe('Movimentações — busca no histórico completo', () => {
  it('sem filtro não oferece a busca nem lê o servidor', () => {
    renderPage();
    expect(botao()).not.toBeInTheDocument();
    expect(getTransactions).not.toHaveBeenCalled();
  });

  it('"250,00" acha os 3 lançamentos de todo o histórico, inclusive os antigos', async () => {
    renderPage();
    await typeSearch('250,00');
    fireEvent.click(botao()!);
    const painel = await screen.findByRole('region', { name: 'Resultado em todo o histórico' });
    expect(getTransactions).toHaveBeenCalledWith('u-teste');
    expect(within(painel).getByRole('status')).toHaveTextContent('Em todo o histórico: 3 lançamentos com este filtro.');
    expect(within(painel).getByText('Aluguel garagem')).toBeInTheDocument();
    expect(within(painel).getByText('10/03/2025')).toBeInTheDocument();
    expect(within(painel).queryByText('Lançamento antigo-80')).not.toBeInTheDocument();
  });

  it('"Abrir" leva o lançamento antigo para edição', async () => {
    const onEdit = renderPage();
    await typeSearch('garagem');
    fireEvent.click(botao()!);
    const painel = await screen.findByRole('region', { name: 'Resultado em todo o histórico' });
    fireEvent.click(within(painel).getByRole('button', { name: 'Abrir Aluguel garagem de 02/01/2025' }));
    expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ id: 'antigo-250b' }));
  });

  it('mudar o filtro descarta o resultado antigo', async () => {
    renderPage();
    await typeSearch('250,00');
    fireEvent.click(botao()!);
    await screen.findByRole('region', { name: 'Resultado em todo o histórico' });
    await typeSearch('80,00');
    await waitFor(() => expect(screen.queryByRole('region', { name: 'Resultado em todo o histórico' })).not.toBeInTheDocument());
    expect(botao()).toBeInTheDocument();
  });

  it('nada encontrado diz isso claramente', async () => {
    renderPage();
    await typeSearch('999,99');
    fireEvent.click(botao()!);
    expect(await screen.findByText('Nenhum lançamento com este filtro em todo o histórico.')).toBeInTheDocument();
  });

  it('falha na leitura avisa e deixa tentar de novo', async () => {
    getTransactions.mockRejectedValueOnce(new Error('rede'));
    renderPage();
    await typeSearch('250,00');
    fireEvent.click(botao()!);
    expect(await screen.findByText('Não consegui ler o histórico completo agora. Tente de novo.')).toBeInTheDocument();
    fireEvent.click(botao()!);
    expect(await screen.findByText('Em todo o histórico: 3 lançamentos com este filtro.')).toBeInTheDocument();
  });

  it('resposta atrasada de um filtro antigo não aparece no filtro novo', async () => {
    let resolve!: (v: Transaction[]) => void;
    getTransactions.mockReturnValueOnce(new Promise<Transaction[]>(r => { resolve = r; }));
    renderPage();
    await typeSearch('250,00');
    fireEvent.click(botao()!);
    expect(screen.getByRole('button', { name: 'Procurando no histórico…' })).toBeDisabled();
    await typeSearch('80,00');
    await act(async () => { resolve(historico); });
    expect(screen.queryByRole('region', { name: 'Resultado em todo o histórico' })).not.toBeInTheDocument();
    expect(botao()).toBeEnabled();
  });

  it('filtro inválido não oferece a busca', async () => {
    renderPage();
    await typeSearch('>abc');
    expect(botao()).not.toBeInTheDocument();
  });

  it('lista vazia oferece a mesma busca no histórico completo (relato: "250,00" no período Tudo)', async () => {
    renderPage();
    await typeSearch('250,00');
    expect(screen.getByText('A busca olhou só os lançamentos carregados. Procure com o mesmo filtro em todo o histórico.')).toBeInTheDocument();
    expect(screen.queryByText('Carregue mais movimentações para continuar procurando.')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Procurar no histórico completo' }));
    const painel = await screen.findByRole('region', { name: 'Resultado em todo o histórico' });
    expect(within(painel).getByRole('status')).toHaveTextContent('Em todo o histórico: 3 lançamentos com este filtro.');
    expect(getTransactions).toHaveBeenCalledTimes(1);
  });

  it('lista vazia sem filtro não oferece a busca no histórico completo', () => {
    renderPage();
    expect(screen.queryByRole('button', { name: 'Procurar no histórico completo' })).not.toBeInTheDocument();
  });
});
