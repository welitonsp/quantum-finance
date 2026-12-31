import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

vi.mock('../../../hooks/useCategories', () => ({
  useCategories: vi.fn(() => ({ categories: [] })),
}));

vi.mock('../../../hooks/useAccounts', () => ({
  useAccounts: vi.fn(() => ({ accounts: [] })),
}));

vi.mock('../../../components/AuditTimeline', () => ({
  default: () => null,
}));

vi.mock('../../../components/TransactionHistoryDrawer', () => ({
  default: () => null,
}));

import TransactionsManager from '../TransactionsManager';

const cents = (value: number): Centavos => value as Centavos;

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-test',
    description: 'Movimentacao',
    value_cents: cents(0),
    schemaVersion: 2,
    type: 'saida',
    category: 'Outros',
    date: '2026-05-01',
    ...overrides,
  } as Transaction;
}

function renderManager(transactions: Transaction[], pagination: { hasMoreTransactions?: boolean; loadMoreTransactions?: () => Promise<void> } = {}) {
  return render(
    <TransactionsManager
      uid="uid-test"
      transactions={transactions}
      loading={false}
      onEdit={vi.fn()}
      onDeleteRequest={vi.fn()}
      onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      categories={[]}
      {...pagination}
    />,
  );
}

/** O filtro de conciliação fica no painel Filtros. */
function filterUnreconciled() {
  fireEvent.click(screen.getByRole('button', { name: 'Filtros avançados' }));
  fireEvent.change(screen.getByLabelText('Filtrar por status de conciliação'), { target: { value: 'unreconciled' } });
}

describe('TransactionsManager: lista, busca e conciliação', () => {
  it('não mostra acumulado parcial, que se confunde com o saldo da conta', () => {
    renderManager([
      tx({ id: 'income', description: 'Salario', type: 'entrada', value_cents: cents(100000), date: '2026-05-01' }),
    ]);

    expect(screen.getByText('Salario')).toBeInTheDocument();
    expect(screen.queryByText(/acumulado/i)).not.toBeInTheDocument();
  });

  it('mantem base vazia sem NaN ou Infinity', () => {
    const { container } = renderManager([]);

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });

  it('busca DEMAE por trecho e marca apenas resultados, sem selecionar itens ocultos', async () => {
    renderManager([
      tx({ id: 'water', description: 'Pagamento DEMAE fictício' }),
      tx({ id: 'market', description: 'Mercado fictício' }),
    ]);
    const input = screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' });
    fireEvent.change(input, { target: { value: ' demae ' } });
    expect(screen.getByText('Pagamento DEMAE fictício')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByText('Mercado fictício')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: 'Marcar todos os resultados' }));
    expect(screen.getByRole('button', { name: /^Apagar 1$/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Selecionar todos os 2 lançamentos/ })).not.toBeInTheDocument();
    fireEvent.change(input, { target: { value: 'mercado' } });
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Apagar 1$/ })).not.toBeInTheDocument());
  });

  it('trocar o período descarta a seleção: nada fora da tela pode ser excluído', async () => {
    const onBatchDelete = vi.fn().mockResolvedValue(undefined);
    const ui = (transactions: Transaction[], scopeKey: string) => (
      <TransactionsManager uid="uid-test" transactions={transactions} loading={false} scopeKey={scopeKey}
        onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={onBatchDelete} categories={[]} />
    );
    const may = tx({ id: 'may', description: 'Compra de maio' });
    const june = tx({ id: 'june', description: 'Compra de junho', date: '2026-06-01' });
    const { rerender } = render(ui([may], '2026-5'));
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar movimentação Compra de maio' }));
    fireEvent.click(screen.getByRole('button', { name: 'Apagar 1' }));
    expect(screen.getByRole('alertdialog')).toBeInTheDocument();

    rerender(ui([june], '2026-6'));
    await waitFor(() => expect(screen.queryByRole('button', { name: /^Apagar/ })).not.toBeInTheDocument());
    // De volta a maio, a escolha e a pergunta também não reaparecem.
    rerender(ui([may], '2026-5'));
    expect(screen.queryByRole('button', { name: /^Apagar/ })).not.toBeInTheDocument();
    expect(onBatchDelete).not.toHaveBeenCalled();
  });

  it('oferece carregar mais páginas quando a busca não acha nada nos registros carregados', () => {
    const loadMore = vi.fn().mockResolvedValue(undefined);
    renderManager([tx({ description: 'Mercado fictício' })], {
      hasMoreTransactions: true, loadMoreTransactions: loadMore,
    });
    fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), {
      target: { value: 'DEMAE' },
    });
    expect(screen.getByText('Nenhuma movimentação nos lançamentos carregados.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais movimentações' }));
    expect(loadMore).toHaveBeenCalledOnce();
  });

  it('filtro Importadas nao conciliadas exclui manuais e conciliadas', () => {
    renderManager([
      tx({
        id: 'manual-pending',
        description: 'Manual pendente',
        source: 'manual',
      }),
      tx({
        id: 'csv-pending',
        description: 'CSV pendente',
        source: 'csv',
      }),
      tx({
        id: 'csv-reconciled',
        description: 'CSV conciliada',
        source: 'csv',
        reconciliationStatus: 'reconciled',
      }),
    ]);

    filterUnreconciled();

    expect(screen.getByText('CSV pendente')).toBeInTheDocument();
    expect(screen.queryByText('Manual pendente')).not.toBeInTheDocument();
    expect(screen.queryByText('CSV conciliada')).not.toBeInTheDocument();
    expect(screen.getByText('Conciliação: Importadas não conciliadas')).toBeInTheDocument();
  });

  it('filtro Importadas nao conciliadas mantem base vazia estavel', () => {
    const { container } = renderManager([]);

    filterUnreconciled();

    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(container.textContent).not.toMatch(/NaN|Infinity/);
  });
});
