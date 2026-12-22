// Movimentações: filtro "Onde" (conta ou cartão) e selo em cada linha. Dados fictícios.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

vi.mock('../../../shared/api/firebase/auth', () => ({ auth: { currentUser: null } }));
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({
  useAccounts: vi.fn(() => ({ accounts: [{ id: 'acc-1', name: 'Conta corrente', type: 'corrente', balance: 0 }] })),
}));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../../shared/services/transactionRepo', () => ({ transactionRepo: { getTransactions: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import TransactionsManager from '../TransactionsManager';
import { GroupHeader } from '../components/GroupHeader';
import { whereBadgeFor } from '../components/TransactionRow';

const tx = (id: string, over: Partial<Transaction> = {}): Transaction => ({
  id, date: '2026-12-05', description: `Lançamento ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', ...over,
}) as Transaction;

const lista = [
  tx('padaria', { description: 'Padaria', accountId: 'acc-1' }),
  tx('mercado', { description: 'Mercado no cartão', cardId: 'card-1' }),
  tx('fatura', { description: 'Fatura paga', accountId: 'acc-1', cardId: 'card-1', paidInvoiceMonth: '2026-11' }),
];
const cards = [{ id: 'card-1', name: 'PERSONALITE' }];

const renderManager = () => render(
  <TransactionsManager
    transactions={lista} loading={false} uid="u1" categories={[]} cards={cards}
    onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn().mockResolvedValue(undefined)}
  />,
);

describe('Movimentações — onde aconteceu cada lançamento', () => {
  it('cada linha mostra a conta, o cartão ou a fatura', () => {
    renderManager();
    expect(screen.getByLabelText('Lançado na conta Conta corrente')).toBeInTheDocument();
    expect(screen.getByLabelText('Lançado no cartão PERSONALITE')).toBeInTheDocument();
    expect(screen.getByLabelText('Pagamento da fatura do cartão PERSONALITE, saiu da conta Conta corrente')).toBeInTheDocument();
  });

  it('escolher o cartão mostra só o que passou por ele', () => {
    renderManager();
    fireEvent.change(screen.getByRole('combobox', { name: 'Onde: conta ou cartão' }), { target: { value: 'card:card-1' } });
    expect(screen.queryByText('Padaria')).not.toBeInTheDocument();
    expect(screen.getByText('Mercado no cartão')).toBeInTheDocument();
    expect(screen.getByText('Fatura paga')).toBeInTheDocument();
  });

  it('escolher a conta esconde as compras feitas no cartão', () => {
    renderManager();
    fireEvent.change(screen.getByRole('combobox', { name: 'Onde: conta ou cartão' }), { target: { value: 'account:acc-1' } });
    expect(screen.getByText('Padaria')).toBeInTheDocument();
    expect(screen.queryByText('Mercado no cartão')).not.toBeInTheDocument();
    expect(screen.getByText('Fatura paga')).toBeInTheDocument();
  });
});

describe('Movimentações — trocar o Onde limpa a seleção', () => {
  it('não deixa marcado o que sumiu da tela', () => {
    renderManager();
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar movimentação Padaria' }));
    expect(screen.getByRole('button', { name: 'Desmarcar movimentação Padaria' })).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox', { name: 'Onde: conta ou cartão' }), { target: { value: 'card:card-1' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Onde: conta ou cartão' }), { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Selecionar movimentação Padaria' })).toBeInTheDocument();
  });
});

describe('Movimentações — linha compacta no celular', () => {
  it('tocar na linha abre e fecha as ações daquele lançamento', () => {
    renderManager();
    const abrir = screen.getByRole('button', { name: 'Mostrar detalhes de Padaria' });
    const acoes = document.getElementById(abrir.getAttribute('aria-controls')!)!;
    expect(abrir).toHaveAttribute('aria-expanded', 'false');
    expect(acoes).toHaveClass('hidden', 'md:flex');
    fireEvent.click(abrir);
    expect(screen.getByRole('button', { name: 'Ocultar detalhes de Padaria' })).toHaveAttribute('aria-expanded', 'true');
    expect(acoes).not.toHaveClass('hidden');
    expect(acoes).toHaveTextContent('HistóricoEditarExcluir');
    expect(screen.getByRole('button', { name: 'Mostrar detalhes de Mercado no cartão' })).toHaveAttribute('aria-expanded', 'false');
  });
});

describe('GroupHeader', () => {
  const header = (totalInCents: number, totalOutCents: number) => render(
    <GroupHeader label="Hoje" count={1} totalInCents={totalInCents} totalOutCents={totalOutCents} netCents={totalInCents - totalOutCents} />,
  ).container.textContent;

  it('não repete o valor quando o grupo só tem saídas ou só entradas', () => {
    expect(header(0, 19_500)?.match(/195,00/g)).toHaveLength(1);
    expect(header(19_500, 0)?.match(/195,00/g)).toHaveLength(1);
  });

  it('mostra o resultado quando há entradas e saídas', () => {
    expect(header(30_000, 10_000)).toMatch(/300,00.*100,00.*200,00/);
  });
});

describe('whereBadgeFor', () => {
  it('sem nome da conta não mostra selo e transferência não ganha selo extra', () => {
    expect(whereBadgeFor(tx('x', { accountId: 'desconhecida' }), {})).toBeNull();
    expect(whereBadgeFor(tx('y', { type: 'transferencia', fromAccountId: 'a', toAccountId: 'b' }), {})).toBeNull();
  });

  it('cartão sem nome conhecido aparece como "Cartão"', () => {
    expect(whereBadgeFor(tx('z', { cardId: 'c9' }), {})?.label).toBe('Cartão');
  });
});
