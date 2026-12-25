// Trava de categoria por tipo no lote: saídas só recebem categoria de despesa,
// entradas só de receita, e uma seleção mista só as que valem para os dois.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import type { UserCategory } from '../../../shared/schemas/categorySchemas';

vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));

import TransactionsManager from '../TransactionsManager';

const category = (name: string, type: UserCategory['type']): UserCategory => ({
  id: name, uid: 'u', name, normalizedName: name.toLowerCase(), type,
  color: '#64748b', icon: '•', isDefault: false, isActive: true,
});

const CATEGORIES = [
  category('Diversos', 'ambos'),
  category('Energia', 'saida'),
  category('Salário', 'entrada'),
  category('13º Salário', 'entrada'),
];

const tx = (id: string, description: string, type: Transaction['type']): Transaction => ({
  id, description, type, category: 'Diversos', date: '2026-12-01',
  value_cents: 23100 as Centavos, schemaVersion: 2,
} as Transaction);

function setup(transactions: Transaction[], search: string) {
  const onBulkUpdate = vi.fn().mockResolvedValue(undefined);
  render(
    <TransactionsManager
      uid="uid-test" transactions={transactions} loading={false}
      onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      onBulkUpdate={onBulkUpdate} categories={CATEGORIES}
    />,
  );
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value: search } });
  return onBulkUpdate;
}

async function openRecategorize() {
  fireEvent.click(await screen.findByRole('button', { name: 'Marcar todos os resultados' }));
  fireEvent.click(screen.getByRole('button', { name: /Re-categorizar/ }));
  const select = screen.getByRole('combobox', { name: 'Selecionar nova categoria' });
  return within(select).getAllByRole('option').map(option => option.textContent);
}

const ROWS = [
  tx('energia', 'Pagamento energia', 'saida'),
  tx('pix-out', 'Pix enviado', 'saida'),
  tx('salario', 'Salário recebido', 'entrada'),
];

describe('lote: categoria só do mesmo tipo', () => {
  it('saídas selecionadas não oferecem Salário nem 13º Salário', async () => {
    setup(ROWS, 'p');
    await waitFor(() => expect(screen.queryByText('Salário recebido')).not.toBeInTheDocument());
    expect(await openRecategorize()).toEqual(['Diversos', 'Energia']);
  });

  it('entradas selecionadas não oferecem categoria de despesa', async () => {
    setup(ROWS, 'recebido');
    await waitFor(() => expect(screen.queryByText('Pix enviado')).not.toBeInTheDocument());
    expect(await openRecategorize()).toEqual(['Diversos', 'Salário', '13º Salário']);
  });

  it('seleção com entradas e saídas só oferece o que vale para as duas e explica', async () => {
    setup(ROWS, 'e');
    await waitFor(() => expect(screen.getByText('Salário recebido')).toBeInTheDocument());
    expect(await openRecategorize()).toEqual(['Diversos']);
    expect(screen.getByText(/A seleção tem entradas e saídas/)).toBeInTheDocument();
  });
});
