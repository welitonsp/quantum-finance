import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import { cardCommitment, openInstallments } from '../../../lib/cardInstallments';
import { projectCardInvoices } from '../../../lib/cardProjection';
import CardDashboard from '../cards/CardDashboard';

const todayISO = '2026-12-30';
const tx = (id: string, description: string, value_cents: number, category: string, date: string) =>
  ({ id, cardId: 'c', description, value_cents, category, date, type: 'saida', source: 'pdf', schemaVersion: 2 }) as Transaction;
const transactions = [
  tx('a', 'LOJA SOL 04/06', 50_000, 'Eletrônicos', '2026-12-11'),
  tx('b', 'OTICA MAR 01/02', 20_000, 'Saúde', '2026-12-12'),
  tx('d', 'POSTO CAMPO', 30_000, 'Transporte', '2026-12-13'),
];
const base = { cardId: 'c', closingDay: 29, transactions };
const projection = projectCardInvoices({ ...base, dueDay: 5, limitCents: 1_000_000 as Centavos, referenceDateISO: todayISO });
const card = {
  id: 'c', name: 'Cartão fictício', closingDay: 29, dueDay: 5,
  metrics: {
    limitCents: 1_000_000, faturaCents: projection.currentInvoiceCents, closedInvoiceCents: projection.closedInvoiceCents,
    closedDueDateISO: projection.closedDueDateISO, invoicePaymentOptions: projection.invoicePaymentOptions,
    ...cardCommitment(projection, 1_000_000 as Centavos, openInstallments({ ...base, todayISO })),
  },
} as unknown as CreditCardWithMetrics;

const show = (onOpenSpending = vi.fn()) => {
  render(<CardDashboard card={card} transactions={transactions} todayISO={todayISO} balanceToReviewCents={0} face={null} onOpenSpending={onOpenSpending} />);
  return onOpenSpending;
};

describe('CardDashboard', () => {
  it('soma o que se deve: fatura fechada, parcelas da aberta e as seguintes', () => {
    show();
    const owed = screen.getByRole('region', { name: 'Quanto você deve no cartão' });
    expect(owed).toHaveTextContent(/2\.200,00/);
    expect(screen.getByTestId('fatura-fechada')).toHaveTextContent(/1\.000,00.*vence 05\/01/);
    expect(screen.getByTestId('fatura-atual')).toHaveTextContent(/700,00.*vence 05\/02/);
    expect(screen.getByTestId('faturas-seguintes')).toHaveTextContent(/500,00.*parcelas em 1 fatura/);
  });

  it('lista as compras parceladas e filtra pelo mês escolhido no gráfico', () => {
    show();
    const list = () => within(screen.getByRole('list', { name: 'Parcelas por vir' })).getAllByRole('listitem');
    expect(list()[0]).toHaveTextContent(/LOJA SOL.*1\.000,00.*4 de 6 já cobradas.*2 × .*500,00, até mar\/27/);
    expect(list()).toHaveLength(2);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de mar\/27: .*500,00/ }));
    expect(list()).toHaveLength(1);
    expect(list()[0]).toHaveTextContent('Parcela 6 de 6');
    fireEvent.click(screen.getByRole('button', { name: 'Ver todas' }));
    expect(list()).toHaveLength(2);
  });

  it('mostra categorias, lojas e maiores compras, e abre a aba Gastos', () => {
    const open = show();
    expect(within(screen.getByRole('list', { name: 'Maiores categorias' })).getAllByRole('listitem')[0]).toHaveTextContent(/Eletrônicos.*500,00.*50% do gasto/);
    expect(screen.getByRole('region', { name: 'Maiores compras' })).toHaveTextContent('LOJA SOL 04/06');
    expect(screen.getByRole('region', { name: 'Lojas que mais levaram' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver gastos/ }));
    expect(open).toHaveBeenCalledOnce();
  });
});
