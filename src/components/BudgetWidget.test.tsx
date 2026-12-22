// Orçamentos: rótulo honesto e um aviso por mês. Dados fictícios.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toast, state } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  state: { insights: [] as unknown[] },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../hooks/useCategories', () => ({ useCategories: () => ({ categories: [] }) }));
vi.mock('../hooks/useBudgets', () => ({
  currentMonthStr: () => '2026-12',
  BudgetUserError: class extends Error {},
  useBudgets: () => ({ insights: state.insights, budgets: [], loading: false, addBudget: vi.fn(), removeBudget: vi.fn() }),
}));

import BudgetWidget from './BudgetWidget';

const insight = (category: string, progress: number, status: string) => ({
  id: category, category, month: '2026-12', targetAmount: 100, targetAmountCents: 10_000, period: 'monthly', createdAt: 0,
  spent: progress * 100, spentCents: progress * 10_000, remaining: 100 - progress * 100, remainingCents: 0, progress,
  projectedSpend: 140, projectedSpendCents: 14_000, status, prevMonthSpentCents: 0, vsLastMonthPct: null,
});

describe('BudgetWidget', () => {
  beforeEach(() => {
    localStorage.clear();
    toast.mockClear();
    state.insights = [insight('Alimentação', 0.96, 'danger'), insight('Lazer', 1.2, 'danger'), insight('Saúde', 0.3, 'success')];
  });

  it('só chama de excedido o que já passou do limite', () => {
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(screen.getAllByText('Excedido')).toHaveLength(1);
    expect(screen.getByText('Deve passar')).toBeInTheDocument();
    expect(screen.getByText(/1 excedida · 1 deve passar/)).toBeInTheDocument();
  });

  it('dá um aviso só, e não repete ao voltar para a tela', () => {
    const { unmount } = render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(toast).toHaveBeenCalledTimes(1);
    expect(toast.mock.calls[0]?.[0]).toMatch(/Alimentação.*Lazer/);
    unmount();
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('avisa de novo quando um orçamento passa de 80% para 100%', () => {
    render(<BudgetWidget uid="u1" transactions={[]} />).unmount();
    state.insights = [insight('Alimentação', 1.01, 'danger')];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(toast).toHaveBeenCalledTimes(2);
  });
});
