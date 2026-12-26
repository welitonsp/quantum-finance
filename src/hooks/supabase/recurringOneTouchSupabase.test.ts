import { describe, it, expect, vi, beforeEach } from 'vitest';

const rpc = vi.fn();
let decisions: { data: unknown; error: unknown } = { data: [], error: null };
let transactions: { data: unknown; error: unknown } = { data: [], error: null };
const from = vi.fn((table: string) => ({
  select: () => ({
    in: () => (table === 'ai_decisions' ? Promise.resolve(decisions) : { is: () => Promise.resolve(transactions) }),
  }),
}));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ rpc, from }) }));

import { markRecurringExecutedSupabase, readRegisteredOccurrences } from './recurringOneTouchSupabase';

describe('markRecurringExecutedSupabase', () => {
  beforeEach(() => rpc.mockReset());

  it('chama a RPC com tarefa, transação e mês', async () => {
    rpc.mockResolvedValue({ data: null, error: null });
    await markRecurringExecutedSupabase('t1', 'x1', '2026-12');
    expect(rpc).toHaveBeenCalledWith('mark_recurring_executed', {
      p_task_id: 't1', p_transaction_id: 'x1', p_month: '2026-12',
    });
  });

  it('traduz os erros do servidor sem ecoar a mensagem do banco', async () => {
    rpc.mockResolvedValue({ data: null, error: { code: 'P0002', message: 'recorrente não encontrada' } });
    await expect(markRecurringExecutedSupabase('t1', 'x1', '2026-12')).rejects.toMatchObject({ code: 'not-found' });
    rpc.mockResolvedValue({ data: null, error: { code: '22023', message: 'mês inválido' } });
    await expect(markRecurringExecutedSupabase('t1', 'x1', '2030-01')).rejects.toMatchObject({ code: 'invalid-argument' });
    rpc.mockResolvedValue({ data: null, error: { code: 'XX000', message: 'boom' } });
    await expect(markRecurringExecutedSupabase('t1', 'x1', '2026-12')).rejects.toMatchObject({
      code: 'internal', message: 'Não foi possível marcar a recorrente como paga.',
    });
  });
});

describe('readRegisteredOccurrences', () => {
  const decision = (ref: string, id: string) => ({ snapshot_ref: ref, result: { id } });

  it('separa o lançamento ativo do que foi excluído e conta as tentativas', async () => {
    decisions = { data: [decision('a', 'x1'), decision('a', 'x2'), decision('b', 'x3')], error: null };
    transactions = { data: [{ id: 'x2' }], error: null };
    expect(await readRegisteredOccurrences(['a', 'b', 'c'])).toEqual(new Map([
      ['a', { transactionId: 'x2', attempts: 2 }], ['b', { transactionId: null, attempts: 1 }],
    ]));
  });

  it('falha em qualquer leitura vira erro, nunca "não registrado"', async () => {
    transactions = { data: null, error: { code: 'XX000' } };
    await expect(readRegisteredOccurrences(['a'])).rejects.toMatchObject({ code: 'unavailable' });
    decisions = { data: null, error: { code: 'XX000' } };
    await expect(readRegisteredOccurrences(['a'])).rejects.toMatchObject({ code: 'unavailable' });
  });
});
