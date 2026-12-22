// Lote E de Dívidas: o contracheque abate o saldo do consignado com um toque. Dados fictícios.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

const debts = vi.hoisted(() => ({ list: [] as unknown[], update: vi.fn(), add: vi.fn() }));
vi.mock('../../hooks/useDebts', () => ({
  useDebts: () => ({ debts: debts.list, loading: false, addDebt: debts.add, updateDebt: debts.update }),
}));
const payments = vi.hoisted(() => ({ enabled: true, register: vi.fn() }));
vi.mock('../debts/debtPayments', () => {
  class DebtPaymentError extends Error {
    readonly code: string;
    constructor(code: string, message: string) { super(message); this.code = code; }
  }
  return { DebtPaymentError, debtPaymentsEnabled: () => payments.enabled, registerPayrollInstallment: payments.register };
});

import PayrollLoansSync from './PayrollLoansSync';
import { DebtPaymentError } from '../debts/debtPayments';

const c = (n: number) => n as Centavos;
const preview = {
  reference: '2031-05',
  items: [{ code: '900010', description: 'Consignado fictício', quantity: '6 de 48', cents: c(45_000), nature: 'Desconto' as const }],
};
const debt = {
  id: 'd1', name: 'Consignado fictício (rubrica 900010)', category: 'emprestimo', active: true,
  installments: 48, paidInstallments: 4, startDate: '2031-01-01', remainingCents: c(1_000_000), interestRate: 0.02,
};

describe('contracheque abate consignado em Dívidas', () => {
  beforeEach(() => {
    debts.update.mockReset().mockResolvedValue(undefined);
    payments.enabled = true;
    let remaining = 1_000_000; let paid = 4;
    payments.register.mockReset().mockImplementation(async (_uid: string, input: { amountCents: number }) => {
      remaining -= input.amountCents; paid += 1;
      return { paymentId: `p${paid}`, appliedCents: input.amountCents, remainingCents: remaining, paidInstallments: paid, active: true };
    });
    debts.list = [debt];
  });

  it('abrir não muda nada; o toque registra uma parcela por mês com a amortização', async () => {
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    await act(async () => { await Promise.resolve(); });
    expect(payments.register).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    await waitFor(() => expect(payments.register).toHaveBeenCalledTimes(2));
    // parcela 5 em abril: 45.000 − 2% de 1.000.000 = 25.000
    expect(payments.register).toHaveBeenNthCalledWith(1, 'sintetico', expect.objectContaining({
      debtId: 'd1', amountCents: 25_000, expectedPaidInstallments: 4, paidOn: '2031-04-01',
    }));
    // parcela 6 em maio: saldo 975.000 → juros 19.500 → 25.500
    expect(payments.register).toHaveBeenNthCalledWith(2, 'sintetico', expect.objectContaining({ amountCents: 25_500, expectedPaidInstallments: 5, paidOn: '2031-05-01' }));
    expect(debts.update).not.toHaveBeenCalled();
    expect(await screen.findByText(/50500 abatidos do saldo/)).toBeTruthy();
  });

  it('contrato divergente não oferece pagamento nem duplicação', async () => {
    debts.list = [{ ...debt, installments: 72 }];
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    expect(await screen.findByRole('alert')).toHaveTextContent(/prazo ou a data estimada/);
    expect(screen.queryByRole('button', { name: /Atualizar parcelas|Criar dívida/ })).toBeNull();
    expect(payments.register).not.toHaveBeenCalled();
    expect(debts.update).not.toHaveBeenCalled();
    expect(debts.add).not.toHaveBeenCalled();
  });

  it('sem o histórico no banco, só avança as parcelas como antes', async () => {
    payments.enabled = false;
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    await waitFor(() => expect(debts.update).toHaveBeenCalledWith('d1', { paidInstallments: 6 }));
    expect(payments.register).not.toHaveBeenCalled();
  });

  it('se o banco recusar, avisa e não marca como feito', async () => {
    payments.register.mockReset().mockRejectedValue(new Error('falhou'));
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText(/abatidos do saldo/)).toBeNull();
  });

  it('parcela que outra janela já registrou: avisa sem lançar em dobro', async () => {
    payments.register.mockReset().mockRejectedValue(new DebtPaymentError('already_registered', 'já registrada'));
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    expect(await screen.findByText(/já tinha sido registrada/)).toBeTruthy();
    expect(payments.register).toHaveBeenCalledTimes(1);
    expect(debts.update).not.toHaveBeenCalled();
    expect(screen.queryByText(/Não foi possível atualizar/)).toBeNull();
  });

  it('dívida quitada por este contracheque não vira convite para criar de novo', async () => {
    debts.list = [{ ...debt, active: false, paidInstallments: 6, remainingCents: c(0) }];
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    expect(await screen.findByText('Consignados deste contracheque já estão em Dívidas.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: /Criar/ })).toBeNull();
  });

  it('saldo que zera antes da contagem do contracheque não avança parcelas fora do histórico', async () => {
    payments.register.mockReset().mockResolvedValue({ paymentId: 'p5', appliedCents: 25_000, remainingCents: 0, paidInstallments: 5, active: false });
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    expect(await screen.findByText(/saldo quitado na parcela 5 de 48/)).toBeTruthy();
    expect(payments.register).toHaveBeenCalledTimes(1);
    expect(debts.update).not.toHaveBeenCalled();
  });
});
