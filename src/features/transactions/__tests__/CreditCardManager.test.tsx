import type React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import CreditCardManager from '../CreditCardManager';

vi.mock('framer-motion', async () => {
  const { createElement, forwardRef, Fragment } = await import('react');
  const makeEl = (tag: string) =>
    forwardRef(function MockMotion(
      { children, animate, initial, exit, transition, whileHover, whileTap, variants, custom, ...props }:
        Record<string, unknown> & { children?: React.ReactNode },
      ref: React.Ref<unknown>,
    ) {
      void animate; void initial; void exit; void transition;
      void whileHover; void whileTap; void variants; void custom;
      return createElement(tag, { ...props, ref: ref as React.Ref<never> }, children);
    });
  return {
    motion:          { div: makeEl('div'), button: makeEl('button'), span: makeEl('span'), tr: makeEl('tr') },
    AnimatePresence: ({ children }: { children?: React.ReactNode }) =>
      createElement(Fragment, null, children),
  };
});

const { store, payInvoice } = vi.hoisted(() => ({ store: vi.fn(), payInvoice: vi.fn() }));
vi.mock('../../../hooks/useCreditCards', () => ({ useCreditCards: store }));
const budgetStore = vi.hoisted(() => ({ addBudget: vi.fn(async () => undefined) }));
vi.mock('../../../hooks/useBudgets', () => ({
  useBudgets: () => ({ budgets: [], insights: [], loading: false, addBudget: budgetStore.addBudget, removeBudget: vi.fn(), updateBudget: vi.fn() }),
}));

const card = {
  id: 'card-1', name: 'Cartão fictício', limit: 100000, closingDay: 20, dueDay: 5,
  metrics: {
    compromisso: 23, alertLevel: 'safe', effectiveAvailableCents: 76943,
    limitCents: 100000, faturaCents: 23057, daysUntilDue: 10,
    closedInvoiceCents: 7241, closedDueDateISO: '2026-12-20',
    invoicePaymentOptions: [{
      competencia: '2026-12', netCents: 23057, status: 'open',
      closingDateISO: '2026-12-20', dueDateISO: '2027-01-05',
    }],
    futureInvoices: [{ competencia: '2027-01', netCents: 9999 }],
    committedFutureCents: 9999,
  },
};

describe('Cartões com histórico de lançamentos', () => {
  beforeEach(() => {
    payInvoice.mockReset();
    store.mockReturnValue({ readyForEstimates: true, loading: false, cards: [card], payInvoice });
  });

  it('preserva cadastro e limite definido, mas não estima fatura nem permite registrar pagamento com dados parciais', () => {
    const loadMore = vi.fn().mockResolvedValue(undefined);
    render(<CreditCardManager uid="teste" historyCoverage="partial" onLoadMoreHistory={loadMore} />);
    expect(screen.getByText(card.name)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Editar' })).toBeVisible();
    expect(screen.getByText(/1\.000,00/)).toBeVisible();
    expect(screen.queryAllByText(/230,57|769,43|72,41|99,99|Uso calculado/)).toHaveLength(0);
    expect(screen.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais lançamentos' }));
    expect(loadMore).toHaveBeenCalledOnce();
    expect(payInvoice).not.toHaveBeenCalled();
  });

  it('fecha a revisão se o histórico perder cobertura e exige nova abertura ao recuperar', () => {
    const { rerender } = render(<CreditCardManager uid="teste" historyCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Pagar fatura' }));
    const form = screen.getByRole('dialog', { name: 'Pagar fatura' });
    fireEvent.change(within(form).getByLabelText('Qual fatura você pagou?'), { target: { value: '2026-12' } });
    expect(within(form).getByText(/230,57/)).toBeVisible();

    rerender(<CreditCardManager uid="teste" historyCoverage="filtered" />);
    expect(screen.queryByRole('dialog', { name: 'Pagar fatura' })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/remova o filtro/i);
    expect(payInvoice).not.toHaveBeenCalled();

    rerender(<CreditCardManager uid="teste" historyCoverage="complete" />);
    expect(screen.getByRole('button', { name: 'Pagar fatura' })).toBeVisible();
    expect(screen.queryByRole('dialog', { name: 'Pagar fatura' })).not.toBeInTheDocument();
  });

  it('não confunde falha ao carregar cartões com lista vazia confirmada', () => {
    store.mockReturnValue({ readyForEstimates: false, loading: false, cards: [], payInvoice });
    const { rerender } = render(<CreditCardManager uid="teste" historyCoverage="complete" />);
    expect(screen.queryByText(/Sem cartões registrados/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Cartões indisponíveis');

    store.mockReturnValue({ readyForEstimates: true, loading: false, cards: [], payInvoice });
    rerender(<CreditCardManager uid="teste" historyCoverage="partial" />);
    expect(screen.getByText(/Sem cartões registrados/)).toBeVisible();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('mostra fatura de zero com histórico confirmado, sem oferecer pagamento', () => {
    store.mockReturnValue({ readyForEstimates: true, loading: false, cards: [{
      ...card, metrics: { ...card.metrics, faturaCents: 0, invoicePaymentOptions: [] },
    }], payInvoice });
    render(<CreditCardManager uid="teste" historyCoverage="complete" />);
    expect(screen.getByTestId('fatura-atual')).toHaveTextContent(/R\$\s*0,00/);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument();
  });

  it('Ver faturas abre a tela de faturas do cartão e fecha de novo', () => {
    render(<CreditCardManager uid="teste" historyCoverage="complete" transactions={[]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver faturas' }));
    expect(screen.getByRole('region', { name: `Faturas do cartão ${card.name}` })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar faturas' }));
    expect(screen.queryByRole('region', { name: `Faturas do cartão ${card.name}` })).not.toBeInTheDocument();
  });

  it('a aba Gastos só soma com o histórico completo', () => {
    const { rerender } = render(<CreditCardManager uid="teste" historyCoverage="partial" transactions={[]} />);
    expect(screen.queryByRole('button', { name: /Ver gastos/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Gastos' }));
    expect(screen.getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
    expect(screen.queryByText(/Nenhuma compra lançada/)).not.toBeInTheDocument();
    rerender(<CreditCardManager uid="teste" historyCoverage="complete" transactions={[]} />);
    expect(screen.getByText(/Nenhuma compra lançada neste cartão/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Painel' }));
    fireEvent.click(screen.getByRole('button', { name: /Ver gastos/ }));
    expect(screen.getByRole('tab', { name: 'Gastos' })).toHaveAttribute('aria-selected', 'true');
  });

  it('reler os cartões não fecha a categoria aberta em Gastos', () => {
    const compra = { id: 't', description: 'SUPERMERCADO SOL', category: 'Alimentação', value_cents: 1000, date: '2026-10-02', type: 'saida', cardId: 'card-1', schemaVersion: 2 };
    const props = { uid: 'teste', historyCoverage: 'complete' as const, transactions: [compra] as never };
    const { rerender } = render(<CreditCardManager {...props} />);
    fireEvent.click(screen.getByRole('button', { name: /Ver gastos/ }));
    fireEvent.click(screen.getByRole('button', { name: /Mercado.*1 compra/ }));
    store.mockReturnValue({ readyForEstimates: false, loading: false, cards: [card], payInvoice });
    rerender(<CreditCardManager {...props} />);
    expect(screen.getByRole('region', { name: 'Gastos em Mercado' })).toBeInTheDocument();
    expect(screen.queryByText(/Cartões indisponíveis/)).not.toBeInTheDocument();
  });
});
