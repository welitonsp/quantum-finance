import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readPayrollCredit } from './readPayrollCredit';

const mock = vi.hoisted(() => {
  const query = {
    select: vi.fn().mockReturnThis(), eq: vi.fn().mockReturnThis(), is: vi.fn().mockReturnThis(),
    gt: vi.fn().mockReturnThis(), order: vi.fn().mockReturnThis(), limit: vi.fn().mockReturnThis(), abortSignal: vi.fn(),
  };
  return { query, getUser: vi.fn(), from: vi.fn(() => query) };
});
vi.mock('../../shared/api/supabase/client', () => ({
  getSupabase: () => ({ from: mock.from, auth: { getUser: mock.getUser } }),
}));
const criteria = { uid: 'ficticio', accountId: 'conta-a', date: '2026-02-03' };
const row = {
  id: 'lancamento-a', user_id: 'ficticio', account_id: 'conta-a', date: criteria.date,
  type: 'entrada', source: 'ofx', value_cents: '400000', description: 'Pagamento fictício',
};
const session = (id: string) => ({ data: { user: { id } }, error: null });
const signal = () => new AbortController().signal;

describe('consulta de crédito OFX por titular, conta e data', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mock.getUser.mockReset().mockResolvedValue(session(criteria.uid));
    mock.query.abortSignal.mockReset().mockResolvedValue({ data: [], error: null });
  });
  it('percorre páginas curtas até uma página vazia e não envia o valor do PDF', async () => {
    mock.query.abortSignal.mockResolvedValueOnce({ data: [row], error: null })
      .mockResolvedValueOnce({ data: [{ ...row, id: 'lancamento-b', value_cents: '500' }], error: null });
    const result = await readPayrollCredit(criteria, signal());
    expect(result).toMatchObject({ status: 'complete', rows: [{ id: row.id, uid: row.user_id, value_cents: 400000 }, { id: 'lancamento-b', value_cents: 500 }] });
    expect(mock.getUser).toHaveBeenCalledTimes(2);
    expect(mock.query.gt.mock.calls).toEqual([['id', 'lancamento-a'], ['id', 'lancamento-b']]);
    for (const [column, value] of Object.entries({ user_id: 'ficticio', account_id: 'conta-a', date: criteria.date, type: 'entrada', source: 'ofx' })) {
      expect(mock.query.eq).toHaveBeenCalledWith(column, value);
    }
    expect(mock.query.eq.mock.calls.some(call => call[0] === 'value_cents')).toBe(false);
    for (const column of ['deleted_at', 'card_id', 'from_account_id', 'to_account_id']) {
      expect(mock.query.is).toHaveBeenCalledWith(column, null);
    }
  });
  it('descarta a leitura parcial quando uma segunda página falha; recusa outra conta', async () => {
    mock.query.abortSignal.mockResolvedValueOnce({ data: [row], error: null })
      .mockResolvedValueOnce({ data: null, error: new Error('fixture') });
    expect(await readPayrollCredit(criteria, signal())).toEqual({ status: 'unavailable' });
    mock.query.abortSignal.mockResolvedValueOnce({ data: [{ ...row, account_id: 'outra' }], error: null });
    expect(await readPayrollCredit(criteria, signal())).toEqual({ status: 'unavailable' });
  });
  it('não retorna dados quando a sessão troca durante a consulta ou o pedido é cancelado', async () => {
    mock.getUser.mockResolvedValueOnce(session(criteria.uid)).mockResolvedValueOnce(session('outro'));
    expect(await readPayrollCredit(criteria, signal())).toEqual({ status: 'unavailable' });
    const cancel = new AbortController();
    cancel.abort();
    mock.from.mockClear();
    expect(await readPayrollCredit(criteria, cancel.signal)).toEqual({ status: 'unavailable' });
    expect(mock.from).not.toHaveBeenCalled();
  });
});
