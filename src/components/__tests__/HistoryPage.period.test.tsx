import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';

vi.mock('../../features/transactions/TransactionsManager', () => ({
  default: ({ transactions }: { transactions: Transaction[] }) => (
    <ul data-testid="lista">{transactions.map(t => <li key={t.id}>{t.id}</li>)}</ul>
  ),
}));

import HistoryPage from '../HistoryPage';

const tx = (id: string, date: string) =>
  ({ id, date, type: 'saida', value_cents: 1000, description: id, category: 'Outros' }) as unknown as Transaction;
const all = [tx('nov25', '2025-11-10'), tx('jan26', '2026-01-05'), tx('mar26', '2026-03-20'), tx('dez26', '2026-12-01')];
const month = [all[3]!];

const shown = () => Array.from(screen.getByTestId('lista').querySelectorAll('li')).map(li => li.textContent);

function renderPage(extra: Partial<Parameters<typeof HistoryPage>[0]> = {}) {
  render(
    <HistoryPage
      transactions={month}
      allTransactions={all}
      currentYear={2026}
      loading={false}
      onEdit={vi.fn()}
      onDeleteRequest={vi.fn()}
      onBatchDelete={vi.fn()}
      {...extra}
    />,
  );
}

describe('HistoryPage — período', () => {
  it('começa no mês do topo', () => {
    renderPage();
    expect(shown()).toEqual(['dez26']);
    expect(screen.getByRole('button', { name: 'Mês do topo' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('ano inteiro mostra o ano do topo e troca de ano', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'Ano inteiro' }));
    expect(shown()).toEqual(['jan26', 'mar26', 'dez26']);
    expect(screen.getByText('3 lançamentos')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2025' } });
    expect(shown()).toEqual(['nov25']);
  });

  it('de/até filtra o intervalo e avisa quando está invertido', () => {
    renderPage();
    fireEvent.click(screen.getByRole('button', { name: 'De / até' }));
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-01-01' } });
    fireEvent.change(screen.getByLabelText('Até'), { target: { value: '2026-03-31' } });
    expect(shown()).toEqual(['jan26', 'mar26']);
    fireEvent.change(screen.getByLabelText('De'), { target: { value: '2026-06-01' } });
    expect(screen.getByRole('alert')).toHaveTextContent('A data inicial precisa ser antes da final.');
    expect(shown()).toEqual([]);
  });

  it('tudo mostra todos e lembra de carregar mais quando há páginas antigas', () => {
    renderPage({ hasMoreTransactions: true });
    fireEvent.click(screen.getByRole('button', { name: 'Tudo' }));
    expect(shown()).toEqual(['nov25', 'jan26', 'mar26', 'dez26']);
    expect(screen.getByText(/Carregar mais/)).toBeInTheDocument();
  });
});
