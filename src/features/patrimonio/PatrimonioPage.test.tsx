// Patrimônio usa as faturas já calculadas e nunca soma passivo sem confirmação. Dados fictícios.
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

vi.mock('../../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage: vi.fn() }) }));
vi.mock('../../hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [{ id: 'a', name: 'Conta', type: 'corrente', balance: 500_000 }], loadingAccounts: false }) }));
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: [{ id: 'c1' }, { id: 'c2' }], totalFaturaCents: 0, loading: false }) }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: [{ id: 'd', active: true, remainingCents: 100_000 }], loading: false }) }));
vi.mock('../../hooks/useGoals', () => ({ useGoals: () => ({ goals: [], loading: false }) }));

import PatrimonioPage from './PatrimonioPage';

const invoice = 63_630 as Centavos;

describe('PatrimonioPage', () => {
  it('desconta as faturas dos cartões do patrimônio', () => {
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="complete" />);
    expect(screen.getByText(/1\.636,30/)).toBeInTheDocument();
    expect(screen.getByText(/3\.363,70/)).toBeInTheDocument();
    expect(screen.getByText('2 cartões')).toBeInTheDocument();
  });

  it('sem confirmação das faturas não mostra passivo nem patrimônio', () => {
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="history" />);
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText(/636,30/)).not.toBeInTheDocument();
  });
});
