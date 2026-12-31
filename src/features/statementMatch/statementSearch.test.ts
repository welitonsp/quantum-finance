import { beforeEach, describe, expect, it, vi } from 'vitest';

const { from } = vi.hoisted(() => ({ from: vi.fn() }));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ from }) }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { amountRange, searchStatement } from './statementSearch';

const calls: [string, ...unknown[]][] = [];
function answers(tables: Record<string, { data: unknown; error: unknown }>) {
  from.mockImplementation((table: string) => {
    const query: Record<string, unknown> = { then: (ok: (value: unknown) => unknown) => Promise.resolve(tables[table] ?? { data: [], error: null }).then(ok) };
    for (const step of ['select', 'eq', 'gte', 'lte', 'is', 'in', 'order', 'limit', 'ilike']) {
      query[step] = (...args: unknown[]) => { if (table === 'transactions') calls.push([step, ...args]); return query; };
    }
    return query;
  });
}
const row = (id: string, description: string, value_cents = 50_000) => ({ id, description, date: '2026-12-19', value_cents });
const period = { from: '2026-10-01', until: '2026-12-31' };

beforeEach(() => { from.mockReset(); calls.length = 0; });

describe('amountRange', () => {
  it.each([
    ['499,26', [49_926, 49_926]], ['R$ 1.250,00', [125_000, 125_000]], ['499', [49_900, 49_999]],
    ['PIX', null], ['30/12', null], ['0', null], ['', null],
  ])('%s', (text, expected) => { expect(amountRange(text)).toEqual(expected); });
});

describe('searchStatement', () => {
  it('traz só saídas de conta que ainda não pagaram nada', async () => {
    answers({
      transactions: { data: [row('livre', 'PIX A'), row('conta', 'PIX B'), row('divida', 'PIX C')], error: null },
      recurring_execution_links: { data: [{ origin_transaction_id: 'conta' }], error: null },
      debt_payments: { data: [{ transaction_id: 'divida' }], error: null },
    });
    expect(await searchStatement(period)).toEqual([{ id: 'livre', description: 'PIX A', date: '2026-12-19', valueCents: 50_000 }]);
    expect(calls).toEqual(expect.arrayContaining([['eq', 'type', 'saida'], ['is', 'card_id', null], ['is', 'paid_invoice_month', null], ['is', 'deleted_at', null]]));
  });

  it('procura por nome sem depender de acento e por valor em centavos', async () => {
    answers({ transactions: { data: [row('1', 'PIX JOÃO'), row('2', 'PIX JAIR')], error: null } });
    expect((await searchStatement({ ...period, text: 'joao' })).map(r => r.id)).toEqual(['1']);
    expect(calls).toContainEqual(['ilike', 'description', '%J___%']);
    await searchStatement({ ...period, text: '500,00' });
    expect(calls).toContainEqual(['gte', 'value_cents', 50_000]);
    expect(calls).toContainEqual(['lte', 'value_cents', 50_000]);
  });

  it('falha de leitura é erro, nunca lista vazia', async () => {
    answers({ transactions: { data: null, error: { message: 'x' } } });
    await expect(searchStatement(period)).rejects.toThrow('Não foi possível conferir');
  });
});
