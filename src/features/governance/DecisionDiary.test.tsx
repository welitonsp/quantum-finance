import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIDecision } from '../../hooks/useDecisions';
import DecisionDiary from './DecisionDiary';

const state = vi.hoisted(() => ({
  budgetCoverage: 'ready' as 'loading' | 'unavailable' | 'ready',
  historyError: false,
  cardsReady: true,
  debtsReady: true,
  reload: vi.fn(),
}));
vi.mock('../../hooks/useAllTransactions', () => ({ useAllTransactions: () => ({ transactions: [], loading: false, error: state.historyError, reload: state.reload }) }));
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: [], loading: false, readyForEstimates: state.cardsReady }) }));
vi.mock('../../hooks/useBudgets', () => ({ useBudgets: () => ({ budgets: [], loading: false, coverage: state.budgetCoverage }) }));
vi.mock('../../hooks/useGoals', () => ({ useGoals: () => ({ goals: [], loading: false }) }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: [], loading: false, error: null, readyForEstimates: state.debtsReady }) }));
const decision: AIDecision = {
  id: 'decision', intent: 'limite', question: 'Criar limite fictício', userDecision: 'confirmed', outcomeStatus: 'applied',
  createdAt: new Date('2026-12-15T12:00:00Z'), resultId: 'budget',
  proposedAction: { kind: 'create_budget', payload: { category: 'Outros', competencia: '2026-12', limitCents: 10000 } },
};
describe('QA-02: cobertura das fontes do diário', () => {
  beforeEach(() => { state.budgetCoverage = 'ready'; state.historyError = false; state.cardsReady = true; state.debtsReady = true; state.reload.mockReset(); });

  it('distingue orçamentos indisponíveis de lista vazia confirmada e se recupera', () => {
    state.budgetCoverage = 'unavailable';
    const { rerender } = render(<DecisionDiary uid="qa" decisions={[]} loading={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível conferir os orçamentos');
    expect(screen.queryByText(/Crie um limite por categoria/)).not.toBeInTheDocument();
    state.budgetCoverage = 'loading';
    rerender(<DecisionDiary uid="qa" decisions={[]} loading={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Conferindo');
    state.budgetCoverage = 'ready';
    rerender(<DecisionDiary uid="qa" decisions={[]} loading={false} />);
    expect(screen.getByRole('status')).toHaveTextContent('Crie um limite por categoria');
  });
  it.each(['cardsReady', 'debtsReady'] as const)('não declara cadastro inexistente se %s falhou', key => {
    state[key] = false;
    render(<DecisionDiary uid="qa" decisions={[]} loading={false} />);
    expect(screen.queryByText(/Crie um limite por categoria/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível conferir');
  });
  it('fonte indisponível não acusa exclusão do limite e mantém acesso ao diário', async () => {
    state.budgetCoverage = 'unavailable';
    render(<DecisionDiary uid="qa" decisions={[decision]} loading={false} />);
    expect(screen.queryByText(/O limite foi apagado/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Ver diário completo/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Diário de Decisões do Copiloto' });
    expect(within(drawer).getByText(/Criar limite fictício/)).toBeInTheDocument();
    expect(within(drawer).getByText('Sem como conferir')).toBeInTheDocument();
    expect(within(drawer).queryByText(/O limite foi apagado/)).not.toBeInTheDocument();
    expect(within(drawer).getAllByText('—').length).toBeGreaterThanOrEqual(2);
  });
  it('falha do histórico mantém alerta e permite tentar novamente', () => {
    state.historyError = true;
    render(<DecisionDiary uid="qa" decisions={[]} loading={false} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Não foi possível ler seus lançamentos');
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(state.reload).toHaveBeenCalledOnce();
    expect(screen.queryByText(/Crie um limite por categoria/)).not.toBeInTheDocument();
  });
});
