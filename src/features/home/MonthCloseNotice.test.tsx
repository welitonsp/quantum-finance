// Aviso de mês a conferir na tela Hoje. Dados fictícios.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';

const readMonthReconciliations = vi.hoisted(() => vi.fn());
vi.mock('../../shared/services/supabase/reconciliationSupabase', () => ({ readMonthReconciliations }));
vi.mock('../transactions/ReconcileAccountDialog', () => ({
  default: ({ account, onClose }: { account: Account; onClose: () => void }) => (
    <button type="button" onClick={onClose}>Fechar janela de {account.name}</button>
  ),
}));

import { MonthCloseNotice } from './MonthCloseNotice';

const account = (id: string, name: string, extra: Partial<Account> = {}) =>
  ({ id, name, type: 'corrente', openingDate: '2026-01-01', ...extra }) as Account;
const accounts = [
  account('a', 'Banco Aurora'),
  account('b', 'Banco Brisa'),
  account('c', 'Fundo Horizonte', { type: 'investimento' }),
  account('d', 'Conta nova', { openingDate: '2027-01-02' }),
];

beforeEach(() => {
  localStorage.clear();
  readMonthReconciliations.mockReset();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2027-01-05T12:00:00Z') });
});
afterEach(() => vi.useRealTimers());

describe('MonthCloseNotice', () => {
  it('lista só as contas com extrato, abertas até o mês e ainda sem fechamento certo', async () => {
    readMonthReconciliations.mockResolvedValue(new Map([['b', -1250 as Centavos]]));
    render(<MonthCloseNotice uid="u1" accounts={accounts} />);
    expect(await screen.findByRole('heading', { name: 'Confira o saldo de dezembro' })).toBeInTheDocument();
    expect(readMonthReconciliations).toHaveBeenCalledWith('2026-12');
    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent('Banco AuroraAinda não conferida');
    expect(rows[1]).toHaveTextContent(/Banco BrisaDiferença de R\$\s12,50/);
  });

  it('some depois que a última conta bate com o extrato', async () => {
    readMonthReconciliations.mockResolvedValueOnce(new Map([['b', 0 as Centavos]]))
      .mockResolvedValueOnce(new Map([['a', 0 as Centavos], ['b', 0 as Centavos]]));
    render(<MonthCloseNotice uid="u1" accounts={accounts} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir Banco Aurora' }));
    fireEvent.click(await screen.findByText('Fechar janela de Banco Aurora'));
    await waitFor(() => expect(screen.queryByTestId('month-close')).not.toBeInTheDocument());
  });

  it('"Agora não" esconde por uma semana', async () => {
    readMonthReconciliations.mockResolvedValue(new Map());
    const first = render(<MonthCloseNotice uid="u1" accounts={accounts} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Agora não' }));
    expect(screen.queryByTestId('month-close')).not.toBeInTheDocument();
    first.unmount();
    vi.setSystemTime(new Date('2027-01-12T12:00:00Z'));
    render(<MonthCloseNotice uid="u1" accounts={accounts} />);
    expect(await screen.findByTestId('month-close')).toBeInTheDocument();
  });

  it('não avisa quando a leitura falha', async () => {
    readMonthReconciliations.mockRejectedValue(new Error('x'));
    const { container } = render(<MonthCloseNotice uid="u1" accounts={accounts} />);
    await waitFor(() => expect(readMonthReconciliations).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
