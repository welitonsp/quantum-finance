import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

const transactions: Transaction[] = [
  { id: 'e', date: '2026-12-01', type: 'entrada', value_cents: 900_000 as Centavos, category: 'Salário', description: 'Salário' },
  { id: 's', date: '2026-12-02', type: 'saida', value_cents: 300_000 as Centavos, category: 'Alimentação', description: 'Mercado' },
];
const recurringTasks: RecurringTask[] = [
  { id: 'r', description: 'Aluguel', value:1800, value_cents: 180_000 as Centavos, category: 'Moradia', type: 'saida', frequency: 'mensal', dueDay: 26, active: true },
];
const source = { today:'2026-12-23', status:'ready' as const, transactions, recurringTasks };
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
    render(<TimelinePage {...source} currentBalanceCents={START} />);
    const days = computeCashflowTimeline({
      currentBalanceCents: START, transactions, recurringTasks,
      today: '2026-12-23', daysAhead: 90, incomeScenario: 'median',
    });
    expect(tile('Entradas previstas')).toBeGreaterThan(0);
    expect(tile('Saldo atual') + tile('Entradas previstas') - tile('Saídas previstas')).toBe(days[days.length - 1]!.balanceCents);
  });

  it('conta só as contas com data; a média diária não vira evento', () => {
    render(<TimelinePage {...source} currentBalanceCents={START} />);
    const day = screen.getByRole('button', { name: /26\/12/ });
    expect(within(day).getByText('1 evento')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Média diária' }));
    expect(screen.getAllByText('Média do dia').length).toBeGreaterThan(0);
  });

  it('com caixa confirmado, a compra no cartão aparece como fatura no vencimento', () => {
    const cards = [{ id: 'c1', name: 'PERSONALITE', closingDay: 29, dueDay: 5, limit: 1000, color: '', active: true }];
    transactions.push({ id: 'cc', date: '2026-12-10', type: 'saida', value_cents: 50_000 as Centavos, category: 'Lazer', description: 'Cinema', cardId: 'c1' });
    try {
      render(<TimelinePage {...source} currentBalanceCents={START} cards={cards} />);
      expect(screen.getByText(/saem do saldo no dia do vencimento da fatura/)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Faturas do cartão' }));
      const day = screen.getByRole('button', { name: /05\/01/ });
      fireEvent.click(day);
      expect(within(day.parentElement!).getAllByText('Fatura PERSONALITE').length).toBeGreaterThan(0);
    } finally {
      transactions.pop();
    }
  });
});

it('suspende a previsão se faltarem páginas ou confirmação das fontes',()=>{
  const {rerender} = render(<TimelinePage {...source} currentBalanceCents={START} status="partial" />);
  expect(screen.getByRole('status')).toHaveTextContent('histórico');
  rerender(<TimelinePage {...source} currentBalanceCents={START} status="unavailable" />);
  expect(screen.queryByText('Saldo atual')).toBeNull();
  expect(screen.getByRole('status')).toHaveTextContent('faturas');
});
