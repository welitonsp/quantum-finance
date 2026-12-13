import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import AccountsManager from '../AccountsManager';

const feed = vi.hoisted(() => vi.fn());
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: feed }));
vi.mock('../../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../../../shared/config/manualCashReview', () => ({ TEST_MANUAL_CASH: true }));

function synthetic(id: string, name: string, type: Account['type']): Account {
  return {
    id, name, type, balance: 130000 as Centavos, openingBalance: 500000 as Centavos,
    createdAt: null, updatedAt: null, schemaVersion: 2,
  };
}

const known = [
  synthetic('nominal', 'Conta fictícia', 'corrente'),
  synthetic('reserve', 'Reserva fictícia', 'poupanca'),
  synthetic('credit', 'Cartão fictício', 'cartao'),
];

const cashPanel = () => within(screen.getByRole('region', { name: 'Conferência de caixa' }));
function setUse(name: string, value: string) {
  const row = cashPanel().getByRole('group', { name });
  fireEvent.change(within(row).getByLabelText('Uso da conta'), { target: { value } });
}
function openAndFill() {
  fireEvent.click(cashPanel().getByRole('button', { name: 'Conferir saldo disponível (teste local)' }));
  setUse('Conta fictícia', 'daily-cash');
  fireEvent.change(cashPanel().getByLabelText('Disponível no banco (R$)'), { target: { value: '850,00' } });
}
function settle() {
  setUse('Reserva fictícia', 'excluded');
  fireEvent.click(cashPanel().getByRole('checkbox'));
  fireEvent.click(cashPanel().getByRole('button', { name: 'Confirmar caixa' }));
}

let read: ReturnType<typeof mockRead>;
function mockRead() {
  return {
    accounts: known, loadingAccounts: false, manualCashReviewRevision: '1' as string | undefined,
    addAccount: vi.fn(), updateAccount: vi.fn(), removeAccount: vi.fn(),
  };
}

beforeEach(() => {
  read = mockRead();
  feed.mockImplementation(() => read);
});

describe('Conferência na tela Contas', () => {
  it('espera classificar todos os ativos e nunca usa o saldo exibido no cadastro', () => {
    render(<AccountsManager uid="synthetic-a" liabilitiesCoverage="complete" />);
    openAndFill();
    expect(cashPanel().getByRole('button', { name: 'Confirmar caixa' })).toBeDisabled();
    expect(cashPanel().getByRole('status')).toHaveTextContent('Saldo não confirmado');
    expect(cashPanel().getByText('Fora do caixa: cartão ou dívida.')).toBeInTheDocument();
    settle();
    expect(cashPanel().getByRole('status')).toHaveTextContent(/R\$\s*850,00 disponíveis/);
    expect(cashPanel().getByRole('status')).not.toHaveTextContent(/1\.300|5\.000/);
    expect(read.updateAccount).not.toHaveBeenCalled();
    expect(read.addAccount).not.toHaveBeenCalled();
  });

  it('apaga o valor ao editar e exige novo consentimento', () => {
    render(<AccountsManager uid="synthetic-a" liabilitiesCoverage="complete" />);
    openAndFill();
    settle();
    fireEvent.change(cashPanel().getByLabelText('Disponível no banco (R$)'), { target: { value: '200,00' } });
    expect(cashPanel().getByRole('status')).toHaveTextContent('Saldo não confirmado');
    expect(cashPanel().getByRole('checkbox')).not.toBeChecked();
  });

  it('não reutiliza uma confirmação após revisão dos dados, falha de leitura ou troca de conta de login', () => {
    const { rerender } = render(<AccountsManager uid="synthetic-a" liabilitiesCoverage="complete" />);
    openAndFill();
    settle();
    read = { ...read, manualCashReviewRevision: '2' };
    rerender(<AccountsManager uid="synthetic-a" liabilitiesCoverage="complete" />);
    expect(cashPanel().queryByText(/850,00/)).not.toBeInTheDocument();
    openAndFill();
    settle();
    rerender(<AccountsManager uid="synthetic-b" liabilitiesCoverage="complete" />);
    expect(cashPanel().queryByText(/850,00/)).not.toBeInTheDocument();
    read = { ...read, manualCashReviewRevision: undefined };
    rerender(<AccountsManager uid="synthetic-b" liabilitiesCoverage="complete" />);
    expect(cashPanel().getByRole('status')).toHaveTextContent('Aguardando lista completa');
    expect(cashPanel().queryByRole('button')).not.toBeInTheDocument();
  });

  it('limpa todo o valor digitado ao perder conexão', () => {
    render(<AccountsManager uid="synthetic-a" liabilitiesCoverage="complete" />);
    openAndFill();
    settle();
    fireEvent(window, new Event('offline'));
    expect(cashPanel().queryByText(/850,00/)).not.toBeInTheDocument();
    expect(cashPanel().getByRole('button', { name: 'Conferir saldo disponível (teste local)' })).toBeInTheDocument();
  });
});
