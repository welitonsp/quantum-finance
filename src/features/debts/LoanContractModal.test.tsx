import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { Centavos } from '../../shared/types/money';
import { fakeHousing } from './housingStatement.fixture';
import { fakeContract } from './loanContract.fixture';
import LoanContractModal from './LoanContractModal';

const read = vi.hoisted(() => vi.fn());
vi.mock('../remuneracao/readRhnetPayslip', () => ({ readRhnetCells: read }));
vi.mock('../../shared/lib/txDate', async importOriginal => ({
  ...await importOriginal<typeof import('../../shared/lib/txDate')>(), todayLocalISO: () => '2029-12-30',
}));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

const loan = (patch: Partial<Debt> = {}): Debt => ({
  id: 'd1', uid: 'u', name: 'Banco Exemplo (rubrica 123456)', creditor: 'Caixa', category: 'emprestimo', active: true,
  totalCents: 120000 as Centavos, remainingCents: 30000 as Centavos, interestRate: 0, installments: 12, paidInstallments: 9,
  dueDayOfMonth: 1, startDate: '2029-04-01', createdAt: '', updatedAt: '', ...patch,
});
const onUpdate = vi.fn(); const onCreate = vi.fn(); const onClose = vi.fn();

async function open(debts: Debt[], contract: Parameters<typeof fakeContract>[0] = {}, pages = fakeContract(contract)) {
  read.mockResolvedValue(pages);
  render(<LoanContractModal debts={debts} onClose={onClose} onUpdate={onUpdate} onCreate={onCreate} />);
  fireEvent.change(screen.getByLabelText(/Planilha de Evolução/), { target: { files: [new File(['x'], 'c.pdf')] } });
  await waitFor(() => expect(screen.queryByText('Lendo o contrato…')).toBeNull());
}

beforeEach(() => { onUpdate.mockReset().mockResolvedValue(undefined); onCreate.mockReset().mockResolvedValue(undefined); onClose.mockReset(); });

describe('LoanContractModal', () => {
  it('mostra saldo e total com juros e só grava com o toque', async () => {
    await open([loan()]);
    expect(screen.getByText('Saldo devedor em 20/12/2029')).toBeInTheDocument();
    expect(screen.getByText('Se pagar até o fim').nextSibling).toHaveTextContent('400,00');
    expect(screen.getByText(/seu salário já pagou a parcela de 05\/01\/2030/)).toBeInTheDocument();
    expect(onUpdate).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar com os números do banco' }));
    expect(await screen.findByText('Dívida atualizada com os números do banco.')).toBeInTheDocument();
    expect(onUpdate).toHaveBeenCalledWith('d1', expect.objectContaining({ totalCents: 106000 }));
  });

  it('aponta a diferença da folha e a parcela prorrogada', async () => {
    await open([loan({ installments: 13, remainingCents: 40000 as Centavos })], { postponed: 3 });
    expect(screen.getByText('A folha prevê 1 parcela a mais que o banco.')).toBeInTheDocument();
    expect(screen.getByText(/prorrogou a parcela de .* o que pode explicar/)).toBeInTheDocument();
  });

  it('pede a escolha quando duas dívidas têm a mesma parcela', async () => {
    await open([loan(), loan({ id: 'd2', name: 'Outro (rubrica 654321)' })]);
    expect(screen.queryByRole('button', { name: 'Atualizar com os números do banco' })).toBeNull();
    fireEvent.change(screen.getByLabelText('Qual dívida é este contrato?'), { target: { value: 'd2' } });
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar com os números do banco' }));
    await waitFor(() => expect(onUpdate).toHaveBeenCalledWith('d2', expect.anything()));
  });

  it('consignado sem cadastro pede o contracheque', async () => {
    await open([]);
    expect(screen.getByText(/Importe primeiro o contracheque/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cadastrar em Dívidas' })).toBeNull();
  });

  it('cadastra o empréstimo comum e avisa quando a gravação falha', async () => {
    onCreate.mockRejectedValueOnce(new Error('x'));
    await open([], { payment: 'Débito em conta' });
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar em Dívidas' }));
    expect(await screen.findByText('Não foi possível gravar. Tente de novo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar em Dívidas' }));
    expect(await screen.findByText('Empréstimo cadastrado em Dívidas.')).toBeInTheDocument();
  });

  it('não compara planilha antiga nem lê outro documento', async () => {
    await open([loan()], { asOf: '2029-06-20' });
    expect(screen.getByText(/Baixe uma atual/)).toBeInTheDocument();
    read.mockResolvedValue([[]]);
    fireEvent.change(screen.getByLabelText(/Planilha de Evolução/), { target: { files: [new File(['x'], 'c.pdf')] } });
    expect(await screen.findByRole('alert')).toHaveTextContent(/não é a/);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(onClose).toHaveBeenCalled();
  });

  describe('financiamento da casa', () => {
    const house = loan({
      name: 'Casa', category: 'financiamento', amortization: 'sac', installments: 100, paidInstallments: 40, interestRate: 0.005,
      totalCents: 10000000 as Centavos, remainingCents: 6003000 as Centavos, monthlyFeeCents: 1950 as Centavos,
    });

    it('não oferece mudança quando só a correção do mês separa os saldos', async () => {
      await open([house], {}, fakeHousing());
      expect(screen.getByText('40 de 100')).toBeInTheDocument();
      expect(screen.getByText(/dentro da correção de um mês/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Atualizar com os números do banco' })).toBeNull();
    });

    it('aponta a contagem diferente e atualiza com o toque', async () => {
      await open([{ ...house, paidInstallments: 39 }], {}, fakeHousing({ overdue: true }));
      expect(screen.getByText(/1 parcela em atraso/)).toBeInTheDocument();
      expect(screen.getByText('O app conta 1 parcela a mais que o banco.')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Atualizar com os números do banco' }));
      expect(await screen.findByText('Financiamento atualizado com os números do banco.')).toBeInTheDocument();
      expect(onUpdate).toHaveBeenCalledWith('d1', expect.objectContaining({ paidInstallments: 40, remainingCents: 6000000 }));
    });

    it('explica o que fazer sem financiamento cadastrado ou com documento antigo', async () => {
      await open([], {}, fakeHousing());
      expect(screen.getByText(/Nenhum financiamento em Dívidas tem 100 parcelas/)).toBeInTheDocument();
      read.mockResolvedValue(fakeHousing({ asOf: '2029-06-20' }));
      fireEvent.change(screen.getByLabelText(/Planilha de Evolução/), { target: { files: [new File(['x'], 'c.pdf')] } });
      expect(await screen.findByText(/Baixe um atual/)).toBeInTheDocument();
    });
  });
});
