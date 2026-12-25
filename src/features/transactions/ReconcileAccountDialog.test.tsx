import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';

let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
const rpc = vi.fn(() => Promise.resolve(rpcResult));
const { mockLog } = vi.hoisted(() => ({ mockLog: vi.fn() }));

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ rpc }) }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: mockLog }));
vi.mock('../../shared/api/firebase/index', () => ({ db: {} }));

import { parseReconciliation, reconcileAccountSupabase } from '../../shared/services/supabase/reconciliationSupabase';
import ReconcileAccountDialog from './ReconcileAccountDialog';
import { previousMonthISO } from '../../shared/lib/reconciliationMonth';
import type { Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';

beforeEach(() => {
  rpcResult = { data: null, error: null };
  vi.clearAllMocks();
});

describe('parseReconciliation', () => {
  it('lê a linha da RPC com bigint em texto', () => {
    expect(parseReconciliation([{ reference_date: '2026-02-28', computed_cents: '280000', difference_cents: '-1000', pending_count: 1 }]))
      .toEqual({ referenceDate: '2026-02-28', computedCents: 280000, differenceCents: -1000, pendingCount: 1 });
  });

  it('resposta vazia ou sem data vira null', () => {
    expect(parseReconciliation([])).toBeNull();
    expect(parseReconciliation([{ computed_cents: 1 }])).toBeNull();
  });
});

describe('reconcileAccountSupabase', () => {
  it('chama reconcile_account com centavos inteiros', async () => {
    rpcResult = { data: [{ reference_date: '2026-03-31', computed_cents: 5, difference_cents: 0, pending_count: 0 }], error: null };
    const out = await reconcileAccountSupabase('acc-1', '2026-03', 5 as Centavos);
    expect(rpc).toHaveBeenCalledWith('reconcile_account', { p_account_id: 'acc-1', p_month: '2026-03', p_statement_cents: 5 });
    expect(out.differenceCents).toBe(0);
  });

  it('erro do banco vira mensagem amigável e log sanitizado', async () => {
    rpcResult = { data: null, error: { message: 'mês anterior ao saldo de abertura da conta', code: '22023' } };
    await expect(reconcileAccountSupabase('acc-1', '2025-01', 0 as Centavos))
      .rejects.toThrow('Esse mês é anterior ao saldo de abertura da conta.');
    expect(mockLog).toHaveBeenCalledWith('account_reconcile', expect.anything());
  });
});

describe('ReconcileAccountDialog', () => {
  const account = { id: 'acc-1', name: 'Corrente', type: 'corrente', balance: 0, openingDate: '2026-01-01' } as Account;

  it('mês padrão é o anterior, inclusive na virada do ano', () => {
    expect(previousMonthISO(new Date('2026-01-15T12:00:00Z'))).toBe('2025-12');
    expect(previousMonthISO(new Date('2026-07-01T12:00:00Z'))).toBe('2026-06');
  });

  it('confere o extrato e mostra a diferença e os pendentes', async () => {
    rpcResult = { data: [{ reference_date: '2026-02-28', computed_cents: 280000, difference_cents: -1000, pending_count: 2 }], error: null };
    render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-02' } });
    fireEvent.change(screen.getByLabelText('Saldo do extrato (R$)'), { target: { value: '2.790,00' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Diferença de'));
    expect(rpc).toHaveBeenCalledWith('reconcile_account', { p_account_id: 'acc-1', p_month: '2026-02', p_statement_cents: 279000 });
    expect(screen.getByRole('status')).toHaveTextContent('falta lançar alguma saída');
    expect(screen.getByRole('status')).toHaveTextContent('2 lançamentos do mês ainda não foram conferidos');
  });

  it('diferença zero fecha o mês', async () => {
    rpcResult = { data: [{ reference_date: '2026-02-28', computed_cents: 280000, difference_cents: 0, pending_count: 0 }], error: null };
    render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-02' } });
    fireEvent.change(screen.getByLabelText('Saldo do extrato (R$)'), { target: { value: '2800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Mês fechado'));
  });

  it.each(['Mês', 'Saldo do extrato (R$)'])('retira o resultado anterior ao editar %s', async (field) => {
    rpcResult = { data: [{ reference_date: '2026-02-28', computed_cents: 280000, difference_cents: 0, pending_count: 0 }], error: null };
    render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-02' } });
    fireEvent.change(screen.getByLabelText('Saldo do extrato (R$)'), { target: { value: '2800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Mês fechado'));
    fireEvent.change(screen.getByLabelText(field), { target: { value: field === 'Mês' ? '2026-03' : '100' } });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('usa a data de Brasília antes de solicitar o saldo do extrato', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date('2026-12-01T01:00:00Z'));
      render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
      expect(screen.getByLabelText('Mês')).toHaveValue('2026-10');
      fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-11' } });
      expect(screen.getByText(/Use o saldo do extrato de 30\/11\/2026/)).toBeVisible();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { computed_cents: null },
    { difference_cents: undefined },
    { difference_cents: 0, computed_cents: 279900 },
    { reference_date: '2026-02-30' },
    { reference_date: '2026-02-27' },
  ])('não declara mês fechado quando o comprovante não é consistente: %o', async (override) => {
    rpcResult = { data: [{ reference_date: '2026-02-28', computed_cents: 280000, difference_cents: 0, pending_count: 0, ...override }], error: null };
    render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Mês'), { target: { value: '2026-02' } });
    fireEvent.change(screen.getByLabelText('Saldo do extrato (R$)'), { target: { value: '2800' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    await waitFor(() => expect(screen.getByRole('alert')).toBeVisible());
    expect(screen.queryByText('Mês fechado: o saldo bate com o extrato.')).not.toBeInTheDocument();
  });

  it('valor inválido não chama o servidor', () => {
    render(<ReconcileAccountDialog account={account} onClose={() => undefined} />);
    fireEvent.change(screen.getByLabelText('Saldo do extrato (R$)'), { target: { value: 'abc' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Informe o saldo do extrato');
    expect(rpc).not.toHaveBeenCalled();
  });
});
