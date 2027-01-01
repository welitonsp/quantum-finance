import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { onlyReserveAccounts, reserveCents, useConfirmedBillPayments, useSpendingPower, type BillsRead } from './useSpendingPower';
import type { Centavos } from '../shared/types/money';
import { mapBill } from '../features/bills/bills';
import { spendingPowerAnswer } from '../features/ai-chat/spendingPowerAnswer';
import type { Account, RecurringTask, Transaction } from '../shared/types/transaction';
import { getBillPaymentIssue } from './billPaymentLinkCoverage';
import { usedTransactionIds } from '../features/statementMatch/statementSearch';

vi.mock('../features/statementMatch/statementSearch', () => ({ usedTransactionIds: vi.fn() }));

/** Constrói uma RecurringTask com defaults sensatos, sobrescrevíveis por caso. */
function task(overrides: Partial<RecurringTask>): RecurringTask {
  return {
    id: 'r1',
    description: 'Aluguel',
    value: 1000,
    category: 'Moradia',
    dueDay: 5,
    active: true,
    type: 'saida',
    frequency: 'mensal',
    ...overrides,
  };
}

describe('useSpendingPower', () => {
  it('sem tarefas: available = saldo − fatura; zona safe quando ≥20% do saldo', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.saldoCents).toBe(100000);
    expect(result.current.pendingCommitmentsCents).toBe(0);
    expect(result.current.availableCents).toBe(100000);
    expect(result.current.zone).toBe('safe');
  });

  it('soma compromissos fixos mensais ainda não executados neste mês', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [
          task({ id: 'a', value_cents: 30000 as Centavos, lastExecutedMonth: '2026-06' }),
          task({ id: 'b', description: 'Internet', value: 200 }),
        ],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    // 30000 (value_cents) + 20000 (toCentavos(200))
    expect(result.current.pendingCommitmentsCents).toBe(50000);
    expect(result.current.pendingCommitments).toEqual([
      { id: 'a', label: 'Aluguel', amountCents: 30000 },
      { id: 'b', label: 'Internet', amountCents: 20000 },
    ]);
    expect(result.current.availableCents).toBe(50000);
  });

  it('prefere value_cents sobre value quando presente', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [task({ value_cents: 12345 as Centavos, value: 999 })],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.pendingCommitmentsCents).toBe(12345);
  });

  it('ignora tarefas inativas, entradas legadas, anuais e já executadas neste mês', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [
          task({ id: 'inactive', active: false, value: 100 }),
          task({ id: 'entrada', type: 'entrada', value: 100 }),
          task({ id: 'receita', type: 'receita', value: 100 }),
          task({ id: 'anual', frequency: 'anual', value: 100 }),
          task({ id: 'executed', lastExecutedMonth: '2026-07', value: 100 }),
        ],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.pendingCommitmentsCents).toBe(0);
    expect(result.current.availableCents).toBe(100000);
  });

  it('modo legado: não desconta a fatura (compras no cartão já saíram do saldo)', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [],
        cardInvoiceCents: 40000 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.cardInvoiceCents).toBe(0);
    expect(result.current.availableCents).toBe(100000);
  });

  it('saldo de caixa: saldo livre = saldo − fixos pendentes − fatura aberta', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [task({ value_cents: 30000 as Centavos })],
        cardInvoiceCents: 40000 as Centavos,
        currentYYYYMM: '2026-07',
        subtractCardInvoice: true,
      }),
    );
    expect(result.current.cardInvoiceCents).toBe(40000);
    expect(result.current.availableCents).toBe(30000);
    expect(result.current.zone).toBe('safe');
  });

  it('zona caution quando disponível entre 0 e 20% do saldo', () => {
    // saldo 1000, compromissos 850 → available 15000 (<20% de 100000)
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [task({ value_cents: 85000 as Centavos })],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.availableCents).toBe(15000);
    expect(result.current.zone).toBe('caution');
  });

  it('zona danger quando disponível é zero', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [task({ value_cents: 100000 as Centavos })],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.availableCents).toBe(0);
    expect(result.current.zone).toBe('danger');
  });

  it('zona danger quando disponível é negativo', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 1000,
        recurringTasks: [task({ value_cents: 150000 as Centavos })],
        cardInvoiceCents: 40000 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.availableCents).toBe(-50000);
    expect(result.current.zone).toBe('danger');
  });

  it('saldo zero com disponível não-positivo é danger (guarda saldoCents > 0)', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 0,
        recurringTasks: [],
        cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-07',
      }),
    );
    expect(result.current.saldoCents).toBe(0);
    expect(result.current.availableCents).toBe(0);
    expect(result.current.zone).toBe('danger');
  });
});

describe('useSpendingPower — recorrentes anuais', () => {
  it('anual entra no mês do vencimento e fica fora nos outros meses', () => {
    const ipva = task({ id: 'ipva', description: 'IPVA', frequency: 'anual', dueMonth: 1, value_cents: 150000 as Centavos });
    const run = (mes: string) => renderHook(() =>
      useSpendingPower({ saldo: 5000, recurringTasks: [ipva], cardInvoiceCents: 0 as Centavos, currentYYYYMM: mes }),
    ).result.current.pendingCommitmentsCents;
    expect(run('2027-01')).toBe(150000);
    expect(run('2027-02')).toBe(0);
  });

  it('anual já lançada no mês não é descontada de novo', () => {
    const ipva = task({ id: 'ipva', frequency: 'anual', dueMonth: 1, value_cents: 150000 as Centavos, lastExecutedMonth: '2027-01' });
    const { result } = renderHook(() =>
      useSpendingPower({ saldo: 5000, recurringTasks: [ipva], cardInvoiceCents: 0 as Centavos, currentYYYYMM: '2027-01' }),
    );
    expect(result.current.pendingCommitmentsCents).toBe(0);
  });
});

describe('useSpendingPower — reserva fora da conta', () => {
  const account = (type: Account['type'], balance: number): Account =>
    ({ id: `${type}-${balance}`, name: type, type, balance: balance as Centavos });
  const accounts = [
    account('corrente', 317042), account('poupanca', 1500000), account('investimento', 6200000), account('divida', 90000),
  ];

  it('soma só poupança e investimentos como reserva', () => {
    expect(reserveCents(accounts)).toBe(7700000);
    expect(reserveCents([])).toBe(0);
  });

  it('calcula o disponível a partir da conta corrente', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 80170.42,
        recurringTasks: [task({ value_cents: 100000 as Centavos })],
        cardInvoiceCents: 50000 as Centavos,
        currentYYYYMM: '2026-12',
        subtractCardInvoice: true,
        reservedCents: reserveCents(accounts),
      }),
    );
    expect(result.current.saldoCents).toBe(317042);
    expect(result.current.reservedCents).toBe(7700000);
    expect(result.current.availableCents).toBe(167042);
  });

  it('a reserva não esconde que a conta corrente ficou no vermelho', () => {
    const { result } = renderHook(() =>
      useSpendingPower({
        saldo: 10000, recurringTasks: [task({ value_cents: 100000 as Centavos })], cardInvoiceCents: 0 as Centavos,
        currentYYYYMM: '2026-12', subtractCardInvoice: true, reservedCents: 950000 as Centavos,
      }),
    );
    expect(result.current.availableCents).toBe(-50000);
    expect(result.current.zone).toBe('danger');
  });

  it('reconhece quem só cadastrou reserva', () => {
    expect(onlyReserveAccounts([account('poupanca', 100)])).toBe(true);
    expect(onlyReserveAccounts(accounts)).toBe(false);
    expect(onlyReserveAccounts([])).toBe(false);
  });
});


describe('H1: compromissos do mês civil, uma ocorrência por origem', () => {
  const bill = (over: Record<string, unknown> = {}) => mapBill({
    kind: 'divida', ref_id: 'loan', month: '2026-12', description: 'Parcela fictícia',
    amount_cents: 80000, due_date: '2026-12-20', status: 'a_vencer', frequency: 'mensal', ...over,
  });
  const input = { saldo: 1000, recurringTasks: [], cardInvoiceCents: 0 as Centavos, currentYYYYMM: '2026-12' };
  const read = (bills: ReturnType<typeof bill>[], status: 'ready' | 'loading' | 'unavailable' = 'ready') =>
    ({ bills, status, today: '2026-12-26' } as const);
  it('abate parcela distinta em dezembro mesmo quando janeiro é o mês de destaque', () => {
    const { result } = renderHook(() => useSpendingPower({ ...input, billsRead: read([
      bill({ status: 'atrasada' }), bill({ month: '2027-01', due_date: '2027-01-20' }),
    ]) }));
    expect(result.current.availableCents).toBe(20000);
    expect(result.current.debtCommitmentsCents).toBe(80000);
    expect(result.current.commitmentsIssue).toBeUndefined();
    expect(spendingPowerAnswer(result.current)).toMatch(/Parcelas de dívidas descontadas: R\$\s800,00/);
  });

  it('paga antecipadamente não desconta de novo; uma conta fixa da fonte e do cadastro entra apenas uma vez', () => {
    const { result } = renderHook(() => useSpendingPower({ ...input, recurringTasks: [task({ value_cents: 30000 as Centavos })], billsRead: read([
      bill({ status: 'paga', paid_on: '2026-12-15' }),
      bill({ kind: 'conta', ref_id: 'r1', description: 'Aluguel', amount_cents: 30000, status: 'atrasada' }),
    ]) }));
    expect(result.current.availableCents).toBe(70000);
    expect(result.current.pendingCommitmentsCents).toBe(30000);
    expect(result.current.debtCommitmentsCents).toBe(0);
  });

  it('pagamento possivelmente feito antes do vencimento exige conferência, não novo desconto', async () => {
    const debt = bill({ due_date: '2026-12-28' });
    const tx = { id: 'bank-payment', type: 'saida', description: 'PIX Parcela fictícia', date: '2026-12-25',
      category: 'Outros', value_cents: 80000 as Centavos } as Transaction;
    const data = { ...read([debt]), transactions: [tx] };
    const mock = vi.mocked(usedTransactionIds).mockReset().mockResolvedValueOnce(new Set());
    const paymentIssue = await getBillPaymentIssue(data);
    const { result, rerender } = renderHook(({ issue }: { issue: Awaited<ReturnType<typeof getBillPaymentIssue>> }) =>
      useSpendingPower({ ...input, billsRead: { ...data, paymentIssue: issue } }), { initialProps: { issue: paymentIssue } });
    expect(result.current.commitmentsIssue).toBe('review');
    mock.mockResolvedValueOnce(new Set([tx.id]));
    rerender({ issue: await getBillPaymentIssue(data) });
    expect(result.current.commitmentsIssue).toBeUndefined();
    expect(result.current.availableCents).toBe(20000);
    mock.mockClear();
    expect(await getBillPaymentIssue({ ...data, transactions: [{ ...tx, type: 'entrada' }] })).toBeUndefined();
    expect(mock).not.toHaveBeenCalled();
  });

  it('virada de mês: pagamento vinculado fora da janela não bloqueia a margem', async () => {
    const previous = { id: 'dec-payment', type: 'saida', description: 'Pagamento dezembro', date: '2026-12-30',
      category: 'Outros', value_cents: 80000 as Centavos } as Transaction;
    const january = { ...input, currentYYYYMM: '2027-01' };
    const row = bill({ month: '2027-01', due_date: '2027-01-02' });
    const data: BillsRead = { status: 'ready', today: '2027-01-01', bills: [row], transactions: [previous] };
    const mock = vi.mocked(usedTransactionIds).mockReset().mockResolvedValueOnce(new Set([previous.id])).mockResolvedValueOnce(new Set());
    const { result, rerender } = renderHook(({ issue }: { issue: Awaited<ReturnType<typeof getBillPaymentIssue>> }) =>
      useSpendingPower({ ...january, billsRead: { ...data, paymentIssue: issue } }), { initialProps: { issue: await getBillPaymentIssue(data) } });
    expect(mock).toHaveBeenCalledWith([previous.id]);
    expect(result.current.commitmentsIssue).toBeUndefined();
    expect(result.current.availableCents).toBe(20000);
    rerender({ issue: await getBillPaymentIssue(data) });
    expect(result.current.commitmentsIssue).toBe('review');
  });

  it('consulta somente candidatos, pausa até confirmar e ignora resposta da sessão anterior', async () => {
    const previous = { id: 'dec-payment', type: 'saida', description: 'Pagamento dezembro', date: '2026-12-30',
      category: 'Outros', value_cents: 80000 as Centavos } as Transaction;
    const row = bill({ month: '2027-01', due_date: '2027-01-02' });
    const data: BillsRead = { status: 'ready', today: '2027-01-01', bills: [row], transactions: [
      previous, { ...previous, id: 'different-amount', value_cents: 99 as Centavos },
      { ...previous, id: 'income', type: 'entrada' },
    ] };
    function deferred() {
      let resolve!: (value: Set<string>) => void;
      const promise = new Promise<Set<string>>(done => { resolve = done; });
      return { promise, resolve };
    }
    const old = deferred();
    const next = deferred();
    const mock = vi.mocked(usedTransactionIds).mockReset().mockReturnValueOnce(old.promise).mockReturnValueOnce(next.promise);
    const { result, rerender } = renderHook(({ uid, read }: { uid: string; read: BillsRead }) => {
      const checked = useConfirmedBillPayments(uid, read);
      return useSpendingPower({ ...input, currentYYYYMM: '2027-01', billsRead: checked });
    }, { initialProps: { uid: 'first', read: data } });
    expect(result.current.commitmentsIssue).toBe('loading');
    await waitFor(() => expect(mock).toHaveBeenCalledWith([previous.id]));
    rerender({ uid: 'second', read: data });
    await waitFor(() => expect(mock).toHaveBeenCalledTimes(2));
    await act(async () => { old.resolve(new Set([previous.id])); });
    expect(result.current.commitmentsIssue).toBe('loading');
    await act(async () => { next.resolve(new Set([previous.id])); });
    expect(result.current.commitmentsIssue).toBeUndefined();
    expect(result.current.availableCents).toBe(20000);
    mock.mockRejectedValueOnce(new Error('consulta falhou'));
    rerender({ uid: 'second', read: { ...data } });
    expect(result.current.commitmentsIssue).toBe('loading');
    await waitFor(() => expect(result.current.commitmentsIssue).toBe('unavailable'));
    mock.mockClear();
    rerender({ uid: 'second', read: { ...data, transactions: [] } });
    expect(result.current.commitmentsIssue).toBeUndefined();
    expect(mock).not.toHaveBeenCalled();
  });

  it.each(['loading','unavailable'] as const)('suspende quando a leitura está %s', status => {
    const { result } = renderHook(() => useSpendingPower({ ...input, billsRead: read([bill()], status) }));
    expect(result.current.commitmentsIssue).toBe(status);
  });

  it.each([
    { bills: [bill({ status: 'a_conferir' })] },
    { bills: [bill({ status: 'a_conferir', month: '2026-11', due_date: '2026-11-20' })] },
    { bills: [bill(), bill()] },
    { bills: [bill({ status: 'paga', paid_on: '2026-12-28' })] },
    { bills: [bill({ amount_cents: 0 })] },
    { bills: [bill(), bill({ kind: 'conta', ref_id: 'r1', description: 'Parcela fictícia' })] },
  ])('suspende com parcela ambígua, anterior, duplicada ou inválida %#', ({ bills }) => {
    const { result } = renderHook(() => useSpendingPower({ ...input, billsRead: read(bills) }));
    expect(result.current.commitmentsIssue).toBe('review');
  });
});
