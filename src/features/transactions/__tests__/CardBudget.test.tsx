// Orçamento do mês visto do cartão, na aba Gastos. Dados fictícios.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import CardBudget from '../cards/CardBudget';

const card = { id: 'card-1' };
const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: `Compra ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Mercado', date: '2026-12-01', cardId: 'card-1', ...over,
}) as Transaction;

const transactions = [
  tx('mercado', { description: 'Supermercado', date: '2026-12-10' }),
  tx('farmacia', { description: 'Farmácia', date: '2026-11-30', value_cents: 5_000 as Centavos, category: 'Saúde' }),
  tx('antiga', { description: 'Posto', date: '2026-10-30' }),
  tx('pagamento', { description: 'FATURA PAGA', date: '2026-12-01', accountId: 'acc', paidInvoiceMonth: '2026-10' }),
];

describe('Orçamento do mês', () => {
  // Hoje 19/12/2026: mês de dezembro. Compras de dezembro e de novembro no cartão.
  const comMeses = [
    ...transactions,
    tx('lazer-nov', { description: 'CINEMA', date: '2026-11-15', category: 'Lazer', value_cents: 30_000 as Centavos }),
  ];

  it('mostra o orçamento da categoria com a parte do cartão e o aviso', () => {
    render(
      <CardBudget
        cardId={card.id}
        transactions={comMeses}
        todayISO="2026-12-19"
        budgets={[{ category: 'Mercado', month: '2026-12', targetAmountCents: 12_000 }]}
      />,
    );
    const secao = screen.getByRole('region', { name: 'Orçamento do mês' });
    const lista = within(secao).getByRole('list', { name: 'Orçamentos do mês' });
    expect(within(lista).getByText('Mercado')).toBeInTheDocument();
    expect(within(lista).getByText(/R\$\s?100,00 no cartão/)).toBeInTheDocument();
    expect(within(lista).getByText('Pode passar do limite')).toBeInTheDocument();
    expect(within(lista).getByText(/no ritmo atual, chega a/)).toBeInTheDocument();
    expect(within(lista).getByRole('progressbar', { name: 'Orçamento de Mercado usado' })).toHaveAttribute('aria-valuenow', '83');
  });

  it('diz quando o gasto já passou do orçamento', () => {
    render(
      <CardBudget
        cardId={card.id}
        transactions={comMeses}
        todayISO="2026-12-19"
        budgets={[{ category: 'Mercado', month: '2026-12', targetAmountCents: 8_000 }]}
      />,
    );
    const lista = within(screen.getByRole('region', { name: 'Orçamento do mês' })).getByRole('list', { name: 'Orçamentos do mês' });
    expect(within(lista).getByText('Passou do limite')).toBeInTheDocument();
    expect(within(lista).getByText(/R\$\s?20,00 acima do orçamento/)).toBeInTheDocument();
  });

  it('sugere orçamento e cria com um toque', async () => {
    const onCreateBudget = vi.fn(async () => undefined);
    render(<CardBudget cardId={card.id} budgets={[]} transactions={comMeses} todayISO="2026-12-19" onCreateBudget={onCreateBudget} />);
    const secao = screen.getByRole('region', { name: 'Orçamento do mês' });
    const sugestoes = within(secao).getByRole('list', { name: 'Sugestões de orçamento' });
    expect(within(sugestoes).getByText('Lazer')).toBeInTheDocument();
    fireEvent.click(within(sugestoes).getByRole('button', { name: /Criar orçamento de Lazer de R\$\s?330,00 para dezembro/ }));
    expect(onCreateBudget).toHaveBeenCalledWith('Lazer', 33_000);
    await screen.findByRole('button', { name: /Criar orçamento de Lazer/ });
  });
});
