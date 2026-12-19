// Extrato da conta: dia a dia, saldo no fim do dia, fatura como saída para o cartão. Dados fictícios.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Account, Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));
const mockUseAccounts = vi.fn();
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: (...args: unknown[]) => mockUseAccounts(...args) }));

import AccountStatementPanel from '../AccountStatementPanel';
import AccountsManager from '../AccountsManager';

const conta = {
  id: 'acc', name: 'Conta corrente', type: 'corrente', balance: 280_000 as Centavos, schemaVersion: 2,
  openingBalance: 100_000 as Centavos, openingDate: '2026-11-30',
} as Account;

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: id, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-12-10', accountId: 'acc', ...over,
}) as Transaction;

const transactions = [
  tx('SALARIO', { type: 'entrada', date: '2026-12-05', value_cents: 500_000 as Centavos }),
  tx('MERCADO', { date: '2026-12-05', value_cents: 20_000 as Centavos, category: 'Mercado' }),
  tx('FATURA PAGA', { date: '2026-12-10', cardId: 'c', paidInvoiceMonth: '2026-11', value_cents: 300_000 as Centavos }),
  tx('COMPRA NO CARTAO', { date: '2026-12-11', cardId: 'c' }),
];

describe('AccountStatementPanel', () => {
  it('lista os dias com o saldo no fim de cada um e deixa a compra do cartão de fora', () => {
    render(
      <AccountStatementPanel account={conta} todayBalanceCents={280_000} accounts={[conta]} cards={[{ id: 'c', name: 'PERSONALITE' }]}
        transactions={transactions} historyComplete todayISO="2026-12-19" onClose={vi.fn()} />,
    );
    const dias = within(screen.getByRole('list', { name: 'Dias do extrato' })).getAllByRole('listitem').filter(li => li.parentElement?.tagName === 'OL');
    expect(dias.map(d => d.textContent)).toEqual([
      expect.stringMatching(/10\/12\/2026.*R\$\s?2\.800,00.*FATURA PAGA.*Pagamento da fatura PERSONALITE/),
      expect.stringMatching(/05\/12\/2026.*R\$\s?5\.800,00.*SALARIO.*MERCADO/),
    ]);
    expect(screen.queryByText('COMPRA NO CARTAO')).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('avisa quando o histórico ainda não carregou todo', () => {
    render(<AccountStatementPanel account={conta} todayBalanceCents={280_000} accounts={[conta]} transactions={transactions} historyComplete={false} todayISO="2026-12-19" onClose={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Mostrando os lançamentos já carregados');
  });

  it('avisa quando abertura mais lançamentos não bate com o saldo de hoje', () => {
    render(<AccountStatementPanel account={conta} todayBalanceCents={290_000} accounts={[conta]} transactions={transactions} historyComplete todayISO="2026-12-19" onClose={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent(/dá R\$\s?2\.800,00, mas o saldo de hoje é R\$\s?2\.900,00/);
  });
});

const hoje = () => new Date().toLocaleDateString('sv-SE');
const estado = (snapshot = true) => ({
  accounts: [conta], loadingAccounts: false, addAccount: vi.fn(), updateAccount: vi.fn(), removeAccount: vi.fn(),
  ...(snapshot ? { accountBalanceSnapshot: { date: hoje(), revision: 1, completeAccountList: true, byAccount: new Map([['acc', 280_000 as Centavos]]) } } : {}),
});

describe('AccountsManager — Ver extrato', () => {
  it('abre e fecha o extrato da conta', () => {
    mockUseAccounts.mockReturnValue(estado());
    render(<AccountsManager uid="u" liabilitiesCoverage="complete" transactions={transactions} historyCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver extrato de Conta corrente' }));
    expect(screen.getByRole('region', { name: 'Extrato da conta Conta corrente' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar extrato' }));
    expect(screen.queryByRole('region', { name: 'Extrato da conta Conta corrente' })).not.toBeInTheDocument();
  });

  it('com filtro de categoria em Movimentações não monta o extrato', () => {
    mockUseAccounts.mockReturnValue(estado());
    render(<AccountsManager uid="u" liabilitiesCoverage="complete" transactions={transactions} historyCoverage="filtered" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver extrato de Conta corrente' }));
    expect(screen.queryByRole('region', { name: 'Extrato da conta Conta corrente' })).not.toBeInTheDocument();
    expect(screen.getByText(/Remova o filtro de categoria em Movimentações/)).toBeInTheDocument();
  });

  it('sem saldo de hoje confirmado ou sem lançamentos não oferece extrato', () => {
    mockUseAccounts.mockReturnValue(estado(false));
    const { unmount } = render(<AccountsManager uid="u" liabilitiesCoverage="complete" transactions={transactions} historyCoverage="complete" />);
    expect(screen.queryByRole('button', { name: 'Ver extrato de Conta corrente' })).not.toBeInTheDocument();
    unmount();
    mockUseAccounts.mockReturnValue(estado());
    render(<AccountsManager uid="u" liabilitiesCoverage="complete" />);
    expect(screen.queryByRole('button', { name: 'Ver extrato de Conta corrente' })).not.toBeInTheDocument();
  });
});
