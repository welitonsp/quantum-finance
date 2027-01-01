import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { rpc, from } = vi.hoisted(() => ({ rpc: vi.fn(), from: vi.fn() }));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ rpc, from }) }));
vi.mock('../../shared/api/supabase/sharedChannel', () => ({ subscribeSharedChannel: () => () => {} }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { notifyLocalChange, tableChannelName } from '../../hooks/supabase/useSupabaseTable';
import type { Centavos } from '../../shared/types/money';
import { FinalInstallmentError } from './bills';
import { findPaymentCandidates, useBills } from './useBills';

const ROW = {
  kind: 'conta', ref_id: 'conta-1', month: '2026-12', description: 'Condomínio fictício', category: 'Moradia',
  amount_cents: 50_000, due_date: '2026-12-20', status: 'atrasada', auto_post: false, frequency: 'mensal',
};
const PAY = { valueCents: 50_000 as Centavos, paidOn: '2026-12-21', accountId: 'cc' };

beforeEach(() => {
  rpc.mockReset().mockImplementation(async (name: string) => ({ data: name === 'my_bills' ? [ROW] : null, count: name === 'my_bills' ? 1 : null, error: null }));
  from.mockReset();
});

async function open() {
  const hook = renderHook(() => useBills('u1'));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook.result;
}

describe('useBills', () => {
  it('registra o pagamento com o valor em centavos e relê a lista do banco', async () => {
    const result = await open();
    await act(() => result.current.pay(result.current.bills[0]!, PAY));
    expect(rpc).toHaveBeenCalledWith('pay_bill', {
      p_task_id: 'conta-1', p_month: '2026-12', p_value_cents: 50_000, p_paid_on: '2026-12-21', p_account_id: 'cc', p_transaction_id: null,
    });
    expect(rpc.mock.calls.filter(call => call[0] === 'my_bills')).toHaveLength(2);
  });

  it('ao ligar a um lançamento existente, não manda a conta', async () => {
    const result = await open();
    await act(() => result.current.pay(result.current.bills[0]!, { ...PAY, transactionId: 'tx-1' }));
    expect(rpc).toHaveBeenCalledWith('pay_bill', expect.objectContaining({ p_account_id: null, p_transaction_id: 'tx-1' }));
  });

  it('parcela de dívida é paga e desfeita pelas funções da dívida', async () => {
    rpc.mockImplementation(async (name: string) => ({ data: name === 'my_bills' ? [{ ...ROW, kind: 'divida', ref_id: 'divida-1' }] : null, count: name === 'my_bills' ? 1 : null, error: null }));
    const result = await open();
    const bill = result.current.bills[0]!;
    await act(() => result.current.pay(bill, PAY));
    await act(() => result.current.undo(bill));
    expect(rpc).toHaveBeenCalledWith('pay_debt_bill', expect.objectContaining({ p_debt_id: 'divida-1' }));
    expect(rpc).toHaveBeenCalledWith('undo_debt_bill', { p_debt_id: 'divida-1', p_month: '2026-12' });
  });

  it('a última parcela menor que o saldo tem aviso próprio; outra falha, mensagem geral', async () => {
    const result = await open();
    const bill = result.current.bills[0]!;
    rpc.mockResolvedValueOnce({ data: null, error: { details: 'final_installment_short' } });
    await expect(result.current.pay(bill, PAY)).rejects.toBeInstanceOf(FinalInstallmentError);
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    await expect(result.current.pay(bill, PAY)).rejects.toThrow('Não foi possível registrar o pagamento.');
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'x' } });
    await expect(result.current.undo(bill)).rejects.toThrow('Não foi possível desfazer o pagamento.');
  });

  it('rejeita uma lista truncada sem apagar a última leitura', async () => {
    const result = await open();
    rpc.mockResolvedValue({ data: [], count: 2, error: null });
    await act(() => result.current.refresh());
    expect(result.current.failed).toBe(true);
    expect(result.current.bills).toHaveLength(1);
    expect(rpc).toHaveBeenCalledWith('my_bills', {}, { count: 'exact' });
  });

  it('suspende a confirmação durante recarga e aceita somente a resposta mais recente', async () => {
    const result = await open();
    let resolveOld!: (value: unknown) => void;
    rpc.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    let old!: Promise<void>;
    await act(async () => { old = result.current.refresh(); });
    expect(result.current.loading).toBe(true);
    rpc.mockResolvedValueOnce({ data: [], count: 0, error: null });
    await act(() => result.current.refresh());
    expect(result.current.loading).toBe(false);
    expect(result.current.bills).toEqual([]);
    await act(async () => { resolveOld({ data: [ROW], count: 1, error: null }); await old; });
    expect(result.current.bills).toEqual([]);
  });

  it('não aceita ocorrências repetidas nem uma contagem ausente', async () => {
    const result = await open();
    for (const count of [null, 2]) {
      rpc.mockResolvedValueOnce({ data: count === null ? [ROW] : [ROW, ROW], count, error: null });
      await act(() => result.current.refresh());
      expect(result.current.failed).toBe(true);
    }
  });

  it('invalida a leitura na virada de mês ao recuperar o foco', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 31, 23, 59));
      const result = await open();
      rpc.mockResolvedValue({ data: [], count: 0, error: null });
      vi.setSystemTime(new Date(2027, 0, 1, 0, 1));
      await act(async () => { window.dispatchEvent(new Event('focus')); });
      expect(result.current.bills).toEqual([]);
      expect(rpc.mock.calls.filter(call => call[0] === 'my_bills')).toHaveLength(2);
    } finally { vi.useRealTimers(); }
  });

  it('relê após mudança local de dívida sem depender da rede em tempo real', async () => {
    const result = await open();
    rpc.mockResolvedValue({ data: [], count: 0, error: null });
    await act(async () => { notifyLocalChange(tableChannelName('debts', 'u1')); });
    expect(result.current.bills).toEqual([]);
  });

  it('rejeita callback de pagamento da conta anterior depois de trocar o titular', async () => {
    const { result, rerender } = renderHook(({ uid }) => useBills(uid), { initialProps: { uid: 'u1' } });
    await waitFor(() => expect(result.current.loading).toBe(false));
    const oldPay = result.current.pay;
    const oldBill = result.current.bills[0]!;
    rpc.mockResolvedValue({ data: [], count: 0, error: null });
    rerender({ uid: 'u2' });
    await waitFor(() => expect(result.current.loading).toBe(false));
    await expect(oldPay(oldBill, PAY)).rejects.toThrow('Sessão alterada');
    expect(rpc.mock.calls.some(call => call[0] === 'pay_bill')).toBe(false);
  });

  it('falha ao reler mantém a última lista e avisa', async () => {
    const result = await open();
    rpc.mockResolvedValue({ data: null, error: { message: 'x' } });
    await act(() => result.current.refresh());
    expect(result.current.bills).toHaveLength(1);
    expect(result.current.failed).toBe(true);
  });
});

describe('findPaymentCandidates', () => {
  const answers = (tables: Record<string, { data: unknown; error: unknown }>) => from.mockImplementation((table: string) => {
    const query: Record<string, unknown> = { then: (ok: (value: unknown) => unknown) => Promise.resolve(tables[table]).then(ok) };
    for (const step of ['select', 'eq', 'gte', 'lte', 'is', 'in', 'order', 'limit', 'or', 'maybeSingle']) query[step] = () => query;
    return query;
  });
  const tx = (id: string, value_cents: number, date = '2026-12-19') => ({ id, description: id, date, value_cents });
  const none = { data: [], error: null };
  const semValorFixo = { data: { name: 'Dívida', creditor: '', remaining_cents: 90_000, fixed_payment_cents: null }, error: null };

  it('deixa de fora o que já paga outra conta ou dívida e põe o valor mais próximo primeiro', async () => {
    answers({
      transactions: { data: [tx('perto', 50_100), tx('igual', 50_000), tx('usado', 50_000), tx('da-divida', 50_000)], error: null },
      recurring_execution_links: { data: [{ origin_transaction_id: 'usado' }], error: null },
      debt_payments: { data: [{ transaction_id: 'da-divida' }], error: null }, debts: semValorFixo,
    });
    const found = await findPaymentCandidates(50_000 as Centavos, '2026-12-20', 'divida-1');
    expect(found.map(row => row.id)).toEqual(['igual', 'perto']);
  });

  it('valor parecido muito depois do vencimento não é sugerido', async () => {
    answers({ transactions: { data: [tx('tarde', 50_100, '2027-01-15')], error: null }, recurring_execution_links: none, debt_payments: none, debts: semValorFixo });
    expect(await findPaymentCandidates(50_000 as Centavos, '2026-12-20', 'divida-1')).toEqual([]);
  });

  it('no valor combinado, o Pix com o nome da dívida aparece com qualquer valor, com ou sem acento', async () => {
    let lists = 0;
    const tables: Record<string, unknown> = {
      recurring_execution_links: none, debt_payments: none,
      debts: { data: { name: 'Empréstimo João', creditor: 'João', remaining_cents: 420_000, fixed_payment_cents: 25_000 }, error: null },
    };
    const or = vi.fn();
    from.mockImplementation((table: string) => {
      const value = table === 'transactions' ? { data: lists++ === 0 ? [] : [{ ...tx('dobro', 50_000), description: 'PIX João' }, { ...tx('outro', 30_000), description: 'PIX Jairo' }], error: null } : tables[table];
      const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve(value).then(ok) };
      for (const step of ['select', 'eq', 'gte', 'lte', 'is', 'in', 'order', 'limit', 'maybeSingle']) query[step] = () => query;
      query['or'] = (filter: string) => { or(filter); return query; };
      return query;
    });
    const found = await findPaymentCandidates(25_000 as Centavos, '2026-12-20', 'divida-1');
    expect(found).toEqual([{ id: 'dobro', description: 'PIX João', date: '2026-12-19', valueCents: 50_000 }]);
    expect(or).toHaveBeenCalledWith('description.ilike.*J___*');
  });

  it('sem conseguir conferir, é erro: confirmar às cegas duplicaria o gasto', async () => {
    answers({ transactions: { data: [tx('igual', 50_000)], error: null }, recurring_execution_links: { data: null, error: {} }, debt_payments: none });
    await expect(findPaymentCandidates(50_000 as Centavos, '2026-12-20')).rejects.toThrow('Não foi possível conferir');
  });
});
