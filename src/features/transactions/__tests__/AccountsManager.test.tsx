import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Account } from '../../../shared/types/transaction';

const mockUpdateAccount = vi.fn();
const mockRemoveAccount = vi.fn();
const mockUseAccounts = vi.fn();
const { toastSuccess, toastError } = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));

vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: toastSuccess, error: toastError }) }));

vi.mock('../../../hooks/useAccounts', () => ({
  useAccounts: (...args: unknown[]) => mockUseAccounts(...args),
}));

import AccountsManager from '../AccountsManager';

const cents = (value: number): Centavos => value as Centavos;

function account(overrides: Partial<Account> = {}): Account {
  return {
    id: 'acc-card',
    name: 'Cartao Teste',
    type: 'cartao',
    balance: cents(-100000),
    schemaVersion: 2,
    createdAt: null,
    updatedAt: null,
    ...overrides,
  } as Account;
}

describe('AccountsManager', () => {
  beforeEach(() => {
    mockUpdateAccount.mockReset();
    mockRemoveAccount.mockReset();
    toastSuccess.mockReset();
    toastError.mockReset();
    mockUseAccounts.mockReturnValue({
      accounts: [account()],
      loadingAccounts: false,
      addAccount: vi.fn(),
      updateAccount: mockUpdateAccount,
      removeAccount: mockRemoveAccount,
    });
  });

  it('compara o extrato na data do cálculo sem gravar nem alterar o saldo', () => {
    const date = new Date().toLocaleDateString('sv-SE');
    const current = account({ id: 'a1', name: 'Corrente fictícia', type: 'corrente',
      openingBalance: cents(100000), openingDate: '2026-01-01', balance: cents(245000) });
    const state = {
      accounts: [current], loadingAccounts: false, addAccount: vi.fn(),
      updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
      accountBalanceSnapshot: { date, revision: 1, completeAccountList: true, byAccount: new Map([['a1', cents(245000)]]) },
    };
    mockUseAccounts.mockReturnValue(state);
    const { rerender } = render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Comparar extrato de Corrente fictícia' }));
    const form = within(screen.getByRole('form', { name: 'Comparação de saldo de Corrente fictícia' }));
    fireEvent.change(form.getByLabelText('Saldo do extrato (R$)'), { target: { value: '2.500,00' } });
    fireEvent.change(form.getByLabelText('Data do extrato'), { target: { value: '2026-01-01' } });
    fireEvent.click(form.getByRole('button', { name: 'Comparar saldos' }));
    expect(form.getByRole('alert')).toHaveTextContent('mesma data do saldo calculado');
    expect(form.queryByText(/Diferença a conferir/)).not.toBeInTheDocument();
    fireEvent.change(form.getByLabelText('Data do extrato'), { target: { value: date } });
    fireEvent.click(form.getByRole('button', { name: 'Comparar saldos' }));
    expect(form.getByRole('status')).toHaveTextContent(/Diferença a conferir.*50,00/);
    expect(mockUpdateAccount).not.toHaveBeenCalled();
    expect(state.addAccount).not.toHaveBeenCalled();
    mockUseAccounts.mockReturnValue({ ...state, accountBalanceSnapshot: { ...state.accountBalanceSnapshot, revision: 2 } });
    rerender(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    expect(screen.queryByText(/Diferença a conferir/)).not.toBeInTheDocument();
  });

  it('não substitui saldo calculado indisponível por abertura ou zero', () => {
    mockUseAccounts.mockReturnValue({
      accounts: [account({ name: 'Conta sem cálculo', type: 'corrente', balance: cents(50000),
        openingBalance: cents(50000), openingDate: '2026-01-01' })],
      loadingAccounts: false, addAccount: vi.fn(), updateAccount: mockUpdateAccount,
      removeAccount: mockRemoveAccount, accountBalanceSnapshot: null,
    });
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    expect(screen.getByText('Indisponível')).toBeVisible();
    expect(screen.getByText('Saldos calculados indisponíveis. Totais não exibidos.')).toBeVisible();
    expect(screen.getByText(/Abertura:.*500,00/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Comparar extrato/ })).not.toBeInTheDocument();
  });

  it('oculta totais quando a lista chega truncada, mesmo com saldo nas contas recebidas', () => {
    const date = new Date().toLocaleDateString('sv-SE');
    const current = account({ id: 'a1', name: 'Corrente fictícia', type: 'corrente',
      openingBalance: cents(100000), openingDate: '2020-01-01', balance: cents(245000) });
    mockUseAccounts.mockReturnValue({
      accounts: [current], loadingAccounts: false, addAccount: vi.fn(),
      updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
      accountBalanceSnapshot: { date, revision: 1, completeAccountList: false, byAccount: new Map([['a1', cents(245000)]]) },
    });
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    const summary = within(screen.getByRole('region', { name: 'Resumo das contas' }));
    expect(summary.getAllByText('—')).toHaveLength(3);
    expect(screen.getByText('Cobertura parcial dos saldos. Totais não exibidos.')).toBeVisible();
    fireEvent.click(screen.getByLabelText('Opções de Corrente fictícia'));
    expect(screen.getByRole('button', { name: 'Comparar extrato de Corrente fictícia' })).toBeVisible();
    expect(mockUseAccounts).toHaveBeenCalledWith('uid-test', true);
  });

  it('exibe zero real só quando a lista vazia foi confirmada', () => {
    const date = new Date().toLocaleDateString('sv-SE');
    const state = {
      accounts: [], loadingAccounts: false, addAccount: vi.fn(),
      updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
      accountBalanceSnapshot: { date, revision: 1, completeAccountList: false, byAccount: new Map() },
    };
    mockUseAccounts.mockReturnValue(state);
    const { rerender } = render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    const summary = within(screen.getByRole('region', { name: 'Resumo das contas' }));
    expect(summary.getAllByText('—')).toHaveLength(3);
    mockUseAccounts.mockReturnValue({ ...state, accountBalanceSnapshot: { ...state.accountBalanceSnapshot, completeAccountList: true } });
    rerender(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    expect(summary.getAllByText(/R\$\s*0,00/)).toHaveLength(3);
  });

  it('mantem saldo negativo ao editar passivo com valor positivo', async () => {
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);

    fireEvent.click(screen.getByRole('button', { name: /^Editar / }));
    fireEvent.change(screen.getByDisplayValue('-1000.00'), { target: { value: '1000' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(mockUpdateAccount).toHaveBeenCalledWith('acc-card', {
        name: 'Cartao Teste',
        type: 'cartao',
        balance: -1000,
      });
    });
  });
  it('salva saldo com centavos sem multiplicar o valor', async () => {
    mockUseAccounts.mockReturnValue({
      accounts: [account({ id: 'acc-cc', name: 'Conta', type: 'corrente', balance: cents(0) })],
      loadingAccounts: false, addAccount: vi.fn(), updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
    });
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);

    fireEvent.click(screen.getByRole('button', { name: /^Editar / }));
    fireEvent.change(screen.getByDisplayValue('0.00'), { target: { value: '1500.50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(mockUpdateAccount).toHaveBeenCalledWith('acc-cc', { name: 'Conta', type: 'corrente', balance: 1500.5 });
    });
  });

  it('salvar edição sem mudar o saldo preserva o valor', async () => {
    mockUseAccounts.mockReturnValue({
      accounts: [account({ id: 'acc-cc', name: 'Conta', type: 'corrente', balance: cents(123456) })],
      loadingAccounts: false, addAccount: vi.fn(), updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
    });
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);

    fireEvent.click(screen.getByRole('button', { name: /^Editar / }));
    expect(screen.getByDisplayValue('1234.56')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(mockUpdateAccount).toHaveBeenCalledWith('acc-cc', { name: 'Conta', type: 'corrente', balance: 1234.56 });
    });
  });

  it('conta nova não oferece cartão nem dívida e aponta os módulos certos', () => {
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: /Nova Conta/ }));
    const tipo = screen.getByLabelText('Tipo');
    const values = Array.from(tipo.querySelectorAll('option')).map(o => o.getAttribute('value'));
    expect(values).toEqual(['corrente', 'poupanca', 'investimento']);
    expect(screen.getByText(/Cartão de crédito fica em Cartões/)).toBeInTheDocument();
  });

  it('conta antiga do tipo cartão mantém o tipo ao editar', () => {
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar Cartao Teste' }));
    expect(screen.getByLabelText('Tipo')).toHaveValue('cartao');
    expect(screen.getByRole('option', { name: 'Cartão de Crédito (antigo)' })).toBeInTheDocument();
  });

  it('Editar e Excluir aparecem em Opções de cada conta', () => {
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    expect(screen.getByRole('button', { name: 'Editar Cartao Teste' })).not.toBeVisible();
    fireEvent.click(screen.getByLabelText('Opções de Cartao Teste'));
    expect(screen.getByRole('button', { name: 'Editar Cartao Teste' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Excluir Cartao Teste' })).toBeVisible();
  });

  it('edita nome, tipo e data de abertura no formulário', async () => {
    mockUseAccounts.mockReturnValue({
      accounts: [account({ id: 'acc-cc', name: 'Itau', type: 'corrente', balance: cents(50000), openingBalance: cents(10000), openingDate: '2026-01-01' })],
      loadingAccounts: false, addAccount: vi.fn(), updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
    });
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar Itau' }));

    expect(screen.getByRole('heading', { name: 'Editar conta' })).toBeInTheDocument();
    expect(screen.getByDisplayValue('100.00')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Nome da Instituição'), { target: { value: 'Itaú Personnalité' } });
    fireEvent.change(screen.getByLabelText('Tipo'), { target: { value: 'poupanca' } });
    fireEvent.change(screen.getByLabelText('Data do saldo'), { target: { value: '2026-02-01' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar alterações' }));

    await waitFor(() => {
      expect(mockUpdateAccount).toHaveBeenCalledWith('acc-cc', {
        name: 'Itaú Personnalité', type: 'poupanca', balance: 100, openingDate: '2026-02-01',
      });
    });
    expect(toastSuccess).toHaveBeenCalledWith('Conta atualizada.');
    expect(screen.queryByRole('heading', { name: 'Editar conta' })).not.toBeInTheDocument();
  });

  it('excluir pede confirmação e avisa o resultado', async () => {
    mockRemoveAccount.mockResolvedValue(undefined);
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Cartao Teste' }));
    expect(screen.getByText(/não são apagados/)).toBeInTheDocument();
    expect(mockRemoveAccount).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Excluir conta' }));
    await waitFor(() => expect(mockRemoveAccount).toHaveBeenCalledWith('acc-card'));
    expect(toastSuccess).toHaveBeenCalledWith('Conta "Cartao Teste" excluída.');
  });

  it('erro ao excluir mantém a confirmação aberta e mostra o aviso', async () => {
    mockRemoveAccount.mockRejectedValue(new Error('falhou'));
    render(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Cartao Teste' }));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir conta' }));
    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(screen.getByRole('button', { name: 'Excluir conta' })).toBeInTheDocument();
  });
});

describe('AccountsManager — cobertura de faturas e dívidas', () => {
  it.each(['loading', 'unavailable', 'history', 'payment-date'] as const)('preserva ativos e esconde totais dependentes com cobertura %s', coverage => {
    mockUseAccounts.mockReturnValue({
      accounts: [account({ type: 'corrente', balance: cents(100000) })],
      loadingAccounts: false, addAccount: vi.fn(), updateAccount: mockUpdateAccount, removeAccount: mockRemoveAccount,
    });
    const { rerender } = render(
      <AccountsManager uid="uid-test" liabilitiesCoverage={coverage} cardInvoiceCents={20000} debtsRemainingCents={30000} />,
    );
    const summary = within(screen.getByRole('region', { name: 'Resumo das contas' }));
    expect(summary.getByText(/R\$\s*1\.000,00/)).toBeVisible();
    expect(summary.getAllByText('—')).toHaveLength(2);
    expect(summary.queryByText(/Inclui/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/Faturas, dívidas e bens|confirmação das faturas, das dívidas e dos bens|histórico completo de lançamentos|Confira a data de pagamento da fatura/i);

    rerender(<AccountsManager uid="uid-test" liabilitiesCoverage="complete" cardInvoiceCents={0} debtsRemainingCents={0} />);
    expect(summary.getByText(/R\$\s*0,00/)).toBeVisible();
    expect(summary.queryByText('—')).not.toBeInTheDocument();

    rerender(<AccountsManager uid="uid-test" liabilitiesCoverage="unavailable" cardInvoiceCents={0} debtsRemainingCents={0} />);
    expect(summary.getAllByText('—')).toHaveLength(2);
    expect(summary.queryByText(/R\$\s*0,00/)).not.toBeInTheDocument();
  });
});
