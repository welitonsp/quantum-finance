// P15 D1: Remuneração é módulo próprio, com atalho em Planejamento. Dados fictícios.
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const setCurrentPage = vi.fn();

vi.mock('../../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage }) }));
vi.mock('../../hooks/useTransactions', () => ({ useTransactions: () => ({ transactions: [], loading: false }) }));
vi.mock('../../hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [] }) }));
vi.mock('../../hooks/useFinancialMetrics', () => ({ useFinancialMetrics: () => ({ metrics: null }) }));
vi.mock('../../components/BudgetWidget', () => ({ default: () => null }));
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
