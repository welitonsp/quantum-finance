// P15 D1: Remuneração é módulo próprio, com atalho em Planejamento. Dados fictícios.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const setCurrentPage = vi.fn();

vi.mock('../../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage }) }));
vi.mock('../../hooks/useTransactions', () => ({ useTransactions: () => ({ transactions: [], loading: false, error: null, hasMoreTransactions: false, isLoadingMore: false, loadMoreTransactions: vi.fn() }) }));
vi.mock('../../hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [] }) }));
vi.mock('../../hooks/useFinancialMetrics', () => ({ useFinancialMetrics: () => ({ metrics: null }) }));
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: [], loading: false, readyForEstimates: true }) }));
vi.mock('../../components/BudgetWidget', () => ({ default: () => null }));
vi.mock('../../hooks/useBudgets', () => ({
  currentMonthStr: () => '2026-12',
  useBudgets: () => ({ budgets: [], insights: [], loading: false, addBudget: vi.fn(), removeBudget: vi.fn(), updateBudget: vi.fn() }),
}));
vi.mock('../../components/GoalsPanel', () => ({ default: () => null }));

import PlanningPage from './PlanningPage';

describe('PlanningPage — atalho para Remuneração', () => {
  it('abre o módulo Remuneração sem embutir a conferência', () => {
    render(<PlanningPage uid="uid-ficticio" />);
    expect(screen.queryByText('Conferência do RHNet')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Abrir Remuneração/ }));
    expect(setCurrentPage).toHaveBeenCalledWith('remuneracao');
  });
});

describe('PlanningPage — plano do mês', () => {
  it('mostra o plano do mês no topo, antes dos orçamentos', () => {
    render(<PlanningPage uid="uid-ficticio" />);
    expect(screen.getByTestId('month-plan')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Plano de dezembro/ })).toBeInTheDocument();
  });
});
