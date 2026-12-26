// Orçamentos: rótulo honesto e um aviso por mês. Dados fictícios.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { toast, state } = vi.hoisted(() => ({
  toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
  state: { insights: [] as unknown[], updateBudget: vi.fn() },
}));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../hooks/useCategories', () => ({ useCategories: () => ({ categories: [] }) }));
vi.mock('../hooks/useBudgets', () => ({
  currentMonthStr: () => '2026-12',
  prevMonthStr: () => '2026-11',
  BudgetUserError: class extends Error {},
  useBudgets: () => ({ insights: state.insights, budgets: [], loading: false, addBudget: vi.fn(), removeBudget: vi.fn(), updateBudget: state.updateBudget }),
}));

import BudgetWidget from './BudgetWidget';

const insight = (category: string, progress: number, status: string) => ({
  id: category, category, month: '2026-12', targetAmount: 100, targetAmountCents: 10_000, period: 'monthly', createdAt: 0,
  spent: progress * 100, spentCents: progress * 10_000, remaining: 100 - progress * 100, remainingCents: 0, progress,
  projectedSpend: 140, projectedSpendCents: 14_000, status, prevMonthSpentCents: 0, vsLastMonthPct: null,
  limitAmount: 100, limitCents: 10_000, availableCents: 0, carriedCents: 0, noCarryReason: 'no-previous',
});

describe('BudgetWidget', () => {
  beforeEach(() => {
    localStorage.clear();
    toast.mockClear();
    state.updateBudget.mockReset().mockResolvedValue(undefined);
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

describe('BudgetWidget: sobra do mês anterior', () => {
  beforeEach(() => {
    localStorage.clear();
    toast.error.mockClear();
    state.updateBudget.mockReset().mockResolvedValue(undefined);
  });

  it('desligada, mostra quanto sobrou e liga com um toque', async () => {
    state.insights = [{ ...insight('Lazer', 0.3, 'success'), availableCents: 12_000, noCarryReason: null }];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    const box = screen.getByRole('checkbox', { name: 'Somar a sobra de novembro em Lazer' });
    expect(box).not.toBeChecked();
    expect(screen.getByText(/120,00/)).toBeInTheDocument();
    fireEvent.click(box);
    await waitFor(() => expect(state.updateBudget).toHaveBeenCalledWith('Lazer', { carryOver: true }));
  });

  it('ligada, mostra o limite já com a sobra e desliga com um toque', async () => {
    state.insights = [{
      ...insight('Lazer', 0.3, 'success'), carryOver: true,
      availableCents: 12_000, carriedCents: 12_000, limitCents: 22_000, limitAmount: 220, noCarryReason: null,
    }];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(screen.getByText(/\/ R\$\s220,00/)).toBeInTheDocument();
    expect(screen.getByText(/\+ R\$\s120,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(state.updateBudget).toHaveBeenCalledWith('Lazer', { carryOver: false }));
  });

  it('sem sobra e desligada, não ocupa espaço no cartão', () => {
    state.insights = [insight('Lazer', 0.3, 'success')];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('ligada, diz por que nada entrou', () => {
    state.insights = [{ ...insight('Lazer', 0.3, 'success'), carryOver: true, noCarryReason: 'nothing-left' }];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    expect(screen.getByText('Nada sobrou de novembro')).toBeInTheDocument();
  });

  it('avisa quando não consegue gravar', async () => {
    state.updateBudget.mockRejectedValue(new Error('x'));
    state.insights = [{ ...insight('Lazer', 0.3, 'success'), availableCents: 12_000, noCarryReason: null }];
    render(<BudgetWidget uid="u1" transactions={[]} />);
    fireEvent.click(screen.getByRole('checkbox'));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('Não foi possível mudar a sobra. Tente de novo.'));
  });
});
