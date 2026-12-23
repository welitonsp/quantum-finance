import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

const transactions = [
  { id: 'e', date: '2026-12-01', type: 'entrada', value_cents: 900_000, category: 'Salário', description: 'Salário' },
  { id: 's', date: '2026-12-02', type: 'saida', value_cents: 300_000, category: 'Alimentação', description: 'Mercado' },
];
const recurringTasks = [
  { id: 'r', description: 'Aluguel', value_cents: 180_000, category: 'Moradia', type: 'saida', frequency: 'mensal', dueDay: 26, active: true },
];
vi.mock('../../hooks/useTransactions', () => ({ useTransactions: () => ({ transactions, loading: false }) }));
const mockCards: { cards: unknown[] } = { cards: [] };
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: mockCards.cards, readyForEstimates: true }) }));
vi.mock('../../hooks/useRecurring', () => ({ useRecurring: () => ({ recurringTasks, loading: false }) }));
vi.mock('../../components/TimelineWidget', () => ({ default: () => null }));

import TimelinePage from './TimelinePage';
import { computeCashflowTimeline } from '../../lib/cashflowTimeline';

const START = 1_000_000 as Centavos;
const cents = (text: string) => Number(text.replace(/\D/g, ''));
const tile = (label: string) => cents(screen.getByText(label).closest('.rounded-xl')!.querySelector('p')!.textContent!);

describe('TimelinePage', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-12-23T12:00:00') }); });
  afterEach(() => { vi.useRealTimers(); });

  it('saldo atual + entradas − saídas fecha com o saldo projetado em 90 dias', () => {
    render(<TimelinePage uid="u" currentBalanceCents={START} />);
    const days = computeCashflowTimeline({
      currentBalanceCents: START, transactions: transactions as never, recurringTasks: recurringTasks as never,
      today: '2026-12-23', daysAhead: 90, incomeScenario: 'median',
    });
    expect(tile('Entradas previstas')).toBeGreaterThan(0);
    expect(tile('Saldo atual') + tile('Entradas previstas') - tile('Saídas previstas')).toBe(days[days.length - 1]!.balanceCents);
  });

  it('conta só as contas com data; a média diária não vira evento', () => {
    render(<TimelinePage uid="u" currentBalanceCents={START} />);
    const day = screen.getByRole('button', { name: /26\/12/ });
    expect(within(day).getByText('1 evento')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Média diária' }));
    expect(screen.getAllByText('Média do dia').length).toBeGreaterThan(0);
  });

  it('com caixa confirmado, a compra no cartão aparece como fatura no vencimento', () => {
    mockCards.cards = [{ id: 'c1', name: 'PERSONALITE', closingDay: 29, dueDay: 5, limit: 1000, color: '', active: true }];
    transactions.push({ id: 'cc', date: '2026-12-10', type: 'saida', value_cents: 50_000, category: 'Lazer', description: 'Cinema', cardId: 'c1' } as never);
    try {
      render(<TimelinePage uid="u" currentBalanceCents={START} cashBasis />);
      expect(screen.getByText(/saem do saldo no dia do vencimento da fatura/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Faturas do cartão' }));
      const day = screen.getByRole('button', { name: /05\/01/ });
      fireEvent.click(day);
      expect(within(day.parentElement!).getAllByText('Fatura PERSONALITE').length).toBeGreaterThan(0);
    } finally {
      mockCards.cards = [];
      transactions.pop();
    }
  });
});
