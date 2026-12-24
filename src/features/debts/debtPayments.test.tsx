// Dívidas · lote C — histórico de pagamentos: serviço (RPC), histórico com desfazer
// e o modal "Abater pagamento" gravando pelo banco. Dados fictícios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { Centavos } from '../../shared/types/money';

const sb = vi.hoisted(() => {
  const order3 = { range: vi.fn() };
  const order2 = { order: vi.fn(() => order3) };
  const order1 = { order: vi.fn(() => order2) };
  const eq = { order: vi.fn(() => order1) };
  const select = { eq: vi.fn(() => eq) };
  const from = vi.fn(() => ({ select: vi.fn(() => select) }));
  return { rpc: vi.fn(), from, limit: order3.range };
});
const hook = vi.hoisted(() => ({
  state: {
    debts: [] as Debt[],
    loading: false,
    addDebt: vi.fn(),
    updateDebt: vi.fn(),
    deleteDebt: vi.fn(),
  },
}));
const toast = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn() }));
const notify = vi.hoisted(() => vi.fn());

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ rpc: sb.rpc, from: sb.from }) }));
vi.mock('../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../../hooks/supabase/useSupabaseTable', () => ({
  notifyLocalChange: notify,
  tableChannelName: (table: string, uid: string) => `${table}:${uid}`,
}));
vi.mock('../../hooks/useDebts', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../hooks/useDebts')>();
  return { ...real, useDebts: () => hook.state };
});
vi.mock('../../shared/components/ui', () => ({ LoadingPage: ({ label }: { label: string }) => <p>{label}</p> }));
vi.mock('react-hot-toast', () => ({ default: toast }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import {
  DebtPaymentError,
  DebtPaymentHistory,
  listDebtPayments,
  debtPaymentErrorFrom,
  mapDebtPaymentRow,
  paidOnLabel,
  registerDebtPayment,
  registerPayrollInstallment,
  undoDebtPayment,
  type DebtPaymentRow,
} from './debtPayments';
import DebtModule from './DebtModule';

function row(over: Partial<DebtPaymentRow> = {}): DebtPaymentRow {
  return {
    id: 'p1', debt_id: 'd1', amount_cents: 12345, applied_cents: '12345',
    counts_installment: true, installment_applied: true, paid_on: '2026-12-10',
    source: 'manual', transaction_id: null, note: 'pix', created_at: '2026-12-10T12:00:00Z', undone_at: null,
    ...over,
  };
}

function debt(over: Partial<Debt> = {}): Debt {
  return {
    id: 'd1', uid: 'u1', name: 'Consignado', creditor: 'Banco fictício',
    totalCents: 1200000 as Centavos, remainingCents: 1000000 as Centavos, interestRate: 0,
    installments: 24, paidInstallments: 4, dueDayOfMonth: 10, startDate: '2026-01-10',
    category: 'emprestimo', active: true, createdAt: '', updatedAt: '',
    ...over,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  hook.state.debts = [];
  hook.state.updateDebt = vi.fn().mockResolvedValue(undefined);
  sb.limit.mockResolvedValue({ data: [], error: null });
});

describe('Dívidas · lote C — serviço', () => {
  it('mapeia a linha do banco (bigint em string, origem desconhecida vira manual)', () => {
    const p = mapDebtPaymentRow(row({ source: 'pix' }));
    expect(p).toMatchObject({ id: 'p1', debtId: 'd1', amountCents: 12345, appliedCents: 12345, installmentApplied: true, source: 'manual', note: 'pix' });
    expect(paidOnLabel('2026-12-10')).toBe('10/12/2026');
  });

  it('traduz os erros do banco sem repassar texto cru', () => {
    expect(debtPaymentErrorFrom({ code: '23505' }).code).toBe('duplicate');
    expect(debtPaymentErrorFrom({ code: 'P0002' }).code).toBe('not_found');
    expect(debtPaymentErrorFrom({ code: '22023', details: 'debt_closed' }).code).toBe('closed');
    expect(debtPaymentErrorFrom({ code: '22023', details: 'final_installment_short' }).message).toMatch(/última parcela precisa quitar o saldo/);
    expect(debtPaymentErrorFrom({ code: '22023', details: 'installment_already_registered' }).code).toBe('already_registered');
    expect(debtPaymentErrorFrom({ code: 'XX', message: 'stack interno' }).message).toBe('Não foi possível salvar o pagamento.');
  });

  it('registerDebtPayment chama a função do banco e avisa a lista de dívidas', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p9', applied_cents: 12345, remaining_cents: 987655, paid_installments: 5, active: true }, error: null });
    const r = await registerDebtPayment('u1', { debtId: 'd1', amountCents: 12345 as Centavos, countsInstallment: true, paidOn: '2026-12-10', source: 'manual' });
    expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', {
      p_debt_id: 'd1', p_amount_cents: 12345, p_counts_installment: true, p_paid_on: '2026-12-10',
      p_source: 'manual', p_transaction_id: null, p_note: '',
    });
    expect(r).toEqual({ paymentId: 'p9', appliedCents: 12345, remainingCents: 987655, paidInstallments: 5, active: true });
    expect(notify).toHaveBeenCalledWith('debts:u1');
  });

  it('recusa valor inválido sem chamar o banco', async () => {
    await expect(registerDebtPayment('u1', { debtId: 'd1', amountCents: 0 as Centavos, countsInstallment: false, paidOn: '2026-12-10', source: 'manual' }))
      .rejects.toBeInstanceOf(DebtPaymentError);
    expect(sb.rpc).not.toHaveBeenCalled();
  });

  it('registerPayrollInstallment manda a contagem esperada para o banco recusar parcela repetida', async () => {
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p9', applied_cents: 20000, remaining_cents: 980000, paid_installments: 5, active: true }, error: null });
    const r = await registerPayrollInstallment('u1', { debtId: 'd1', amountCents: 20000 as Centavos, expectedPaidInstallments: 4, paidOn: '2026-11-01', note: 'parcela 5' });
    expect(sb.rpc).toHaveBeenCalledWith('register_payroll_installment', {
      p_debt_id: 'd1', p_amount_cents: 20000, p_expected_paid_installments: 4, p_paid_on: '2026-11-01', p_note: 'parcela 5',
    });
    expect(r.paidInstallments).toBe(5);
    expect(notify).toHaveBeenCalledWith('debts:u1');
  });

  it('registerPayrollInstallment: parcela já registrada vira erro legível e não avisa a lista', async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { code: '22023', details: 'installment_already_registered' } });
    await expect(registerPayrollInstallment('u1', { debtId: 'd1', amountCents: 20000 as Centavos, expectedPaidInstallments: 4, paidOn: '2026-11-01' }))
      .rejects.toMatchObject({ code: 'already_registered' });
    expect(notify).not.toHaveBeenCalled();
    await expect(registerPayrollInstallment('u1', { debtId: 'd1', amountCents: 20000 as Centavos, expectedPaidInstallments: -1, paidOn: '2026-11-01' }))
      .rejects.toBeInstanceOf(DebtPaymentError);
  });

  it('erro do banco não avisa a lista', async () => {
    sb.rpc.mockResolvedValue({ data: null, error: { code: '22023', details: 'debt_closed' } });
    await expect(undoDebtPayment('u1', 'p1')).rejects.toMatchObject({ code: 'closed' });
    expect(notify).not.toHaveBeenCalled();
  });
});

describe('Dívidas · lote C — histórico com desfazer', () => {
  it('só carrega ao abrir e desfaz com confirmação', async () => {
    sb.limit
      .mockResolvedValueOnce({ data: [row(), row({ id: 'p2', applied_cents: 5000, paid_on: '2026-11-10', source: 'extrato', undone_at: '2026-11-11T00:00:00Z' })], error: null })
      .mockResolvedValueOnce({ data: [row({ undone_at: '2026-12-11T00:00:00Z' })], error: null });
    sb.rpc.mockResolvedValue({ data: { remaining_cents: 1000000, paid_installments: 4, active: true }, error: null });
    render(<DebtPaymentHistory uid="u1" debtId="d1" />);
    expect(sb.from).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamentos' }));
    const list = await screen.findByTestId('debt-payment-history');
    await waitFor(() => expect(within(list).getByText(/10\/12\/2026/)).toBeTruthy());
    expect(within(list).getByText('Desfeito')).toBeTruthy();
    expect(within(list).getByText(/Extrato/)).toBeTruthy();

    fireEvent.click(within(list).getByRole('button', { name: /Desfazer pagamento de/ }));
    expect(sb.rpc).not.toHaveBeenCalled();
    fireEvent.click(within(list).getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('undo_debt_payment', { p_payment_id: 'p1' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Pagamento desfeito. O valor voltou ao saldo.'));
    await waitFor(() => expect(within(list).getAllByText('Desfeito')).toHaveLength(1));
  });

  it('avisa quando o lançamento criado com o pagamento também saiu', async () => {
    sb.limit
      .mockResolvedValueOnce({ data: [row()], error: null })
      .mockResolvedValueOnce({ data: [row({ undone_at: '2026-12-11T00:00:00Z' })], error: null });
    sb.rpc.mockResolvedValue({ data: { remaining_cents: 1000000, paid_installments: 4, active: true, transaction_removed: true }, error: null });
    render(<DebtPaymentHistory uid="u1" debtId="d1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamentos' }));
    fireEvent.click(await screen.findByRole('button', { name: /Desfazer pagamento de/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Pagamento desfeito. O valor voltou ao saldo e o lançamento criado com ele foi excluído.'));
  });

  it('com o histórico aberto, recarrega quando o saldo da dívida muda', async () => {
    sb.limit
      .mockResolvedValueOnce({ data: [row()], error: null })
      .mockResolvedValueOnce({ data: [row({ id: 'p3', paid_on: '2026-12-15' }), row()], error: null });
    const { rerender } = render(<DebtPaymentHistory uid="u1" debtId="d1" refreshKey="1000:4" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamentos' }));
    const list = await screen.findByTestId('debt-payment-history');
    await waitFor(() => expect(within(list).getByText(/10\/12\/2026/)).toBeTruthy());
    expect(within(list).queryByText(/15\/12\/2026/)).toBeNull();
    rerender(<DebtPaymentHistory uid="u1" debtId="d1" refreshKey="900:5" />);
    await waitFor(() => expect(within(list).getByText(/15\/12\/2026/)).toBeTruthy());
    expect(sb.limit).toHaveBeenCalledTimes(2);
  });

  it('fechado, não recarrega quando o saldo muda', () => {
    const { rerender } = render(<DebtPaymentHistory uid="u1" debtId="d1" refreshKey="1000:4" />);
    rerender(<DebtPaymentHistory uid="u1" debtId="d1" refreshKey="900:5" />);
    expect(sb.from).not.toHaveBeenCalled();
  });

  it('lê o histórico inteiro em páginas', async () => {
    const page = (n: number, start: number) => Array.from({ length: n }, (_, i) => row({ id: `p${start + i}` }));
    sb.limit
      .mockResolvedValueOnce({ data: page(500, 0), error: null })
      .mockResolvedValueOnce({ data: page(3, 500), error: null });
    const all = await listDebtPayments('d1');
    expect(all).toHaveLength(503);
    expect(sb.limit).toHaveBeenNthCalledWith(1, 0, 499);
    expect(sb.limit).toHaveBeenNthCalledWith(2, 500, 999);
  });

  it('mostra erro se o histórico não carrega', async () => {
    sb.limit.mockResolvedValueOnce({ data: null, error: { code: 'XX' } });
    render(<DebtPaymentHistory uid="u1" debtId="d1" />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver pagamentos' }));
    expect(await screen.findByText('Não foi possível carregar o histórico.')).toBeTruthy();
  });
});

describe('Dívidas · lote C — abater pelo banco', () => {
  it('o modal grava pela função do banco com a data escolhida, sem update direto', async () => {
    hook.state.debts = [debt()];
    sb.rpc.mockResolvedValue({ data: { payment_id: 'p9', applied_cents: 12345, remaining_cents: 987655, paid_installments: 5, active: true }, error: null });
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: /Abater pagamento/ }));
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '123,45' } });
    fireEvent.change(within(dialog).getByLabelText('Data do pagamento'), { target: { value: '2026-12-08' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    await waitFor(() => expect(sb.rpc).toHaveBeenCalledWith('register_debt_payment', expect.objectContaining({
      p_debt_id: 'd1', p_amount_cents: 12345, p_counts_installment: true, p_paid_on: '2026-12-08', p_source: 'manual',
    })));
    expect(hook.state.updateDebt).not.toHaveBeenCalled();
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith('Pagamento abatido.'));
    expect(screen.getAllByRole('button', { name: 'Ver pagamentos' }).length).toBeGreaterThan(0);
  });

  it('erro do banco aparece no modal e nada é fechado', async () => {
    hook.state.debts = [debt()];
    sb.rpc.mockResolvedValue({ data: null, error: { code: '22023', details: 'debt_closed' } });
    render(<DebtModule uid="u1" />);
    fireEvent.click(screen.getByRole('button', { name: /Abater pagamento/ }));
    const dialog = screen.getByRole('dialog', { name: 'Abater pagamento' });
    fireEvent.change(within(dialog).getByLabelText('Valor pago (R$)'), { target: { value: '10,00' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Abater' }));
    expect(await within(dialog).findByText('Essa dívida já está quitada.')).toBeTruthy();
  });
});
