import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { create, search } = vi.hoisted(() => ({ create: vi.fn(), search: vi.fn() }));
vi.mock('../../shared/services/transactionRepo', () => ({ transactionRepo: { createManualTransactionWithHistory: create } }));
vi.mock('../../shared/services/supabase/transactionRepoSupabase', () => ({ listTransactionsInPeriodForDedupe: search }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { formatBRL, type Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import PayrollNetLaunch from './PayrollNetLaunch';
import { payrollNetDescription, PAYROLL_NET_TAG, type PayrollNetRecord } from './payrollNetLaunch';

const record = { id: '6afbdd40-e65c-4f66-b5b9-86d8ccc6ad77', label: 'Órgão fictício', competence: '2026-11-01', net: 500_000 as Centavos } satisfies PayrollNetRecord;
const accounts = [{ id: 'cc', name: 'Conta fictícia', type: 'corrente' }] as unknown as Account[];
const credit = (extra: object) => ({ id: 'tx-1', type: 'entrada', description: 'CREDITO', date: '2026-11-28', value_cents: 500_000, tags: [], ...extra });

const start = (rows: unknown[] | null) => {
  search.mockResolvedValue(rows ? { status: 'complete', rows } : { status: 'unavailable' });
  render(<PayrollNetLaunch uid="u1" record={record} accounts={accounts} format={formatBRL} />);
  fireEvent.change(screen.getByLabelText('Data do pagamento'), { target: { value: '2026-11-28' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
};

beforeEach(() => {
  localStorage.clear();
  create.mockReset().mockResolvedValue('novo');
  search.mockReset();
});

describe('PayrollNetLaunch', () => {
  it('sem nada parecido na conta, lança a entrada em centavos', async () => {
    start([]);
    expect(await screen.findByRole('status')).toHaveTextContent('lançado em Movimentações');
    expect(create).toHaveBeenCalledExactlyOnceWith('u1', expect.objectContaining({
      value_cents: 500_000, type: 'entrada', category: 'Salário', accountId: 'cc', date: '2026-11-28',
    }), expect.any(String));
  });

  it('crédito igual já no extrato: pergunta e não duplica', async () => {
    start([credit({})]);
    fireEvent.click(await screen.findByRole('button', { name: /É este pagamento/ }));
    expect(screen.getByRole('status')).toHaveTextContent('Nada foi lançado');
    expect(create).not.toHaveBeenCalled();
  });

  it('mesma competência já lançada com outro valor: retificação não lança de novo', async () => {
    start([credit({ description: payrollNetDescription(record), tags: [PAYROLL_NET_TAG], value_cents: 480_000 })]);
    fireEvent.click(await screen.findByRole('button', { name: /É retificação/ }));
    expect(create).not.toHaveBeenCalled();
  });

  it('sem conseguir conferir a conta, não lança', async () => {
    start(null);
    expect(await screen.findByRole('alert')).toHaveTextContent('Nada foi lançado');
    expect(create).not.toHaveBeenCalled();
  });

  it('falha ao gravar permite tentar de novo', async () => {
    create.mockRejectedValueOnce(new Error('x'));
    start([]);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível lançar');
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[0]![2]).toBe(create.mock.calls[1]![2]);
  });
});
