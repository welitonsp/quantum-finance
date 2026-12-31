// Ligar lançamentos a uma dívida ao categorizar em Movimentações. Dados fictícios.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

const m = vi.hoisted(() => ({ register: vi.fn(), undo: vi.fn(), used: vi.fn(), saved: vi.fn(), search: vi.fn(), from: vi.fn(), toast: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn(), loading: vi.fn(), dismiss: vi.fn() }) }));
vi.mock('./debtPayments', async (importOriginal) => ({ ...await importOriginal<typeof import('./debtPayments')>(), registerDebtPayment: m.register, undoDebtPayment: m.undo }));
vi.mock('../statementMatch/statementSearch', async (importOriginal) => ({
  ...await importOriginal<typeof import('../statementMatch/statementSearch')>(), usedTransactionIds: m.used, areSaved: m.saved, searchStatement: m.search,
}));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ from: m.from }) }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));
vi.mock('react-hot-toast', () => ({ default: m.toast }));

import { DebtLinkField, linkPaymentsAndNotify } from './DebtLinkField';
import { asDebtPayment, linkBlocker, linkableDebts, linkPaymentsToDebt } from './debtLinks';
import { DebtPaymentError } from './debtPayments';
import { saveDismissed } from './dismissedPayments';
import { shiftDays } from '../statementMatch/statementSearch';
import { todayLocalISO } from '../../shared/lib/txDate';

const debt = (over: Partial<Debt> = {}): Debt => ({
  id: 'd1', uid: 'u1', name: 'Empréstimo Fulana', creditor: 'Fulana', totalCents: 100_000 as Centavos, remainingCents: 100_000 as Centavos,
  interestRate: 0, installments: 4, paidInstallments: 0, dueDayOfMonth: 10, startDate: '2026-01-10', category: 'emprestimo', active: true,
  fixedPaymentCents: 25_000 as Centavos, createdAt: '2026-06-01T12:00:00Z', updatedAt: '', ...over,
});
const pay = (id: string, date: string, valueCents = 25_000) => ({ id, date, valueCents: valueCents as Centavos });
const tx = (over: Partial<Transaction> = {}) => ({
  id: 't1', description: 'PIX FULANA', type: 'saida', date: '2026-07-10', value: 250, value_cents: 25_000, category: 'Diversos', ...over,
}) as Transaction;
const links = (debtRows: unknown[], billRows: unknown[] = []) => m.from.mockImplementation((table: string) => {
  const query: Record<string, unknown> = { then: (ok: (v: unknown) => unknown) => Promise.resolve({ data: table === 'debt_payments' ? debtRows : billRows, error: null }).then(ok) };
  for (const step of ['select', 'eq', 'is', 'limit']) query[step] = () => query;
  return query;
});

beforeEach(() => {
  vi.clearAllMocks();
  m.used.mockReset().mockResolvedValue(new Set());
  m.saved.mockReset().mockResolvedValue(true);
  m.search.mockReset().mockResolvedValue([]);
  localStorage.clear();
  m.undo.mockReset().mockResolvedValue({});
  let left = 100_000;
  let paid = 0;
  m.register.mockReset().mockImplementation(async (_uid: string, input: { amountCents: number; transactionId: string }) => {
    left -= input.amountCents;
    paid += 1;
    return { paymentId: `p-${input.transactionId}`, appliedCents: input.amountCents, remainingCents: left, paidInstallments: paid, active: left > 0 };
  });
});

describe('o que pode abater', () => {
  it('só saída da conta; cartão, fatura, entrada e parte dividida ficam de fora', () => {
    expect(asDebtPayment(tx())).toEqual(pay('t1', '2026-07-10'));
    for (const over of [{ type: 'entrada' }, { cardId: 'c' }, { paidInvoiceMonth: '2026-07' }, { splitGroupId: 's' }, { installmentGroupId: 'g' }] as Partial<Transaction>[]) {
      expect(asDebtPayment(tx(over))).toBeNull();
    }
  });

  it('consignado e dívida quitada não aparecem', () => {
    expect(linkableDebts([debt(), debt({ id: 'f', name: 'Consignado (rubrica 900010)' }), debt({ id: 'q', active: false })]).map(d => d.id)).toEqual(['d1']);
  });

  it('pagamento de antes do cadastro já está fora do saldo', () => {
    expect(linkBlocker(debt(), pay('a', '2026-05-31'))).toContain('já desconta');
    expect(linkBlocker(debt(), pay('a', '2026-06-01'))).toBeNull();
    expect(linkBlocker(debt({ interestRate: 0.02, fixedPaymentCents: null }), pay('a', '2026-07-01', 1_000))).toContain('dívida com juros');
  });
});

describe('linkPaymentsToDebt', () => {
  it('abate do mais antigo para o mais novo e pula o que já pagou outra coisa', async () => {
    m.used.mockResolvedValue(new Set(['usado']));
    const outcome = await linkPaymentsToDebt('u1', debt(), [pay('novo', '2026-08-10'), pay('usado', '2026-07-15'), pay('velho', '2026-07-10'), pay('antes', '2026-01-10')]);
    expect(m.register.mock.calls.map(c => (c[1] as { transactionId: string }).transactionId)).toEqual(['velho', 'novo']);
    expect(outcome).toMatchObject({ paymentIds: ['p-velho', 'p-novo'], abatedCents: 50_000, skipped: 2, settled: false, error: null });
  });

  it('os juros do segundo pagamento saem do saldo que ficou depois do primeiro', async () => {
    const comJuros = debt({ interestRate: 0.02, installments: 2, fixedPaymentCents: null });
    await linkPaymentsToDebt('u1', comJuros, [pay('a', '2026-07-10', 51_505), pay('b', '2026-08-10', 51_505)]);
    // 1º: 51.505 − 2.000 de juros; 2º: quita os 50.495 que sobraram.
    expect(m.register.mock.calls.map(c => (c[1] as { amountCents: number }).amountCents)).toEqual([49_505, 50_495]);
  });

  it('dívida quitada no meio: o resto não é gravado', async () => {
    const outcome = await linkPaymentsToDebt('u1', debt(), [pay('a', '2026-07-10', 100_000), pay('b', '2026-08-10')]);
    expect(m.register).toHaveBeenCalledTimes(1);
    expect(outcome).toMatchObject({ settled: true, skipped: 1 });
  });

  it('falha no meio diz o que já entrou', async () => {
    m.register.mockResolvedValueOnce({ paymentId: 'p1', appliedCents: 25_000, remainingCents: 75_000, paidInstallments: 1, active: true })
      .mockRejectedValueOnce(new DebtPaymentError('duplicate', 'Esse lançamento já abateu uma dívida.'));
    const outcome = await linkPaymentsToDebt('u1', debt(), [pay('a', '2026-07-10'), pay('b', '2026-08-10')]);
    expect(outcome).toMatchObject({ paymentIds: ['p1'], error: 'Esse lançamento já abateu uma dívida.' });
  });
});

describe('antes de abater', () => {
  const comJuros = debt({ interestRate: 0.02, installments: 4, fixedPaymentCents: null, createdAt: '2020-01-01T12:00:00Z', startDate: '2020-01-01' });
  const day = (ago: number) => shiftDays(todayLocalISO(), -ago);
  const antigo = { ...pay('antigo', day(40), 26_262), description: 'EMPRESTIMO FULANA' };

  it('edição que não chegou ao banco não abate nada', async () => {
    m.saved.mockResolvedValue(false);
    const outcome = await linkPaymentsToDebt('u1', debt(), [pay('a', '2026-07-10')]);
    expect(m.register).not.toHaveBeenCalled();
    expect(outcome).toMatchObject({ paymentIds: [], error: expect.stringContaining('ainda não chegou ao banco') });
  });

  it('com juros, espera o pagamento mais antigo que ficou de fora', async () => {
    m.search.mockResolvedValue([antigo]);
    const outcome = await linkPaymentsToDebt('u1', comJuros, [pay('novo', day(10), 26_262)]);
    expect(m.register).not.toHaveBeenCalled();
    expect(outcome.error).toContain('EMPRESTIMO FULANA');
  });

  it('escolhido junto, entra primeiro; ignorado ou de outra dívida não segura', async () => {
    m.search.mockResolvedValue([antigo]);
    expect((await linkPaymentsToDebt('u1', comJuros, [pay('novo', day(10), 26_262), antigo])).paymentIds).toEqual(['p-antigo', 'p-novo']);
    m.search.mockResolvedValue([{ ...antigo, description: 'MERCADO' }]);
    expect((await linkPaymentsToDebt('u1', comJuros, [pay('n2', day(10), 26_262)])).error).toBeNull();
    m.search.mockResolvedValue([antigo]);
    saveDismissed('u1', new Set(['antigo']));
    expect((await linkPaymentsToDebt('u1', comJuros, [pay('n3', day(10), 26_262)])).error).toBeNull();
  });

  it('sem juros a ordem não muda o saldo: nem procura', async () => {
    await linkPaymentsToDebt('u1', debt(), [pay('a', '2026-07-10')]);
    expect(m.search).not.toHaveBeenCalled();
  });
});

describe('linkPaymentsAndNotify', () => {
  it('avisa o que saiu do saldo e Desfazer devolve do último para o primeiro', async () => {
    await linkPaymentsAndNotify('u1', debt(), [pay('a', '2026-07-10'), pay('b', '2026-08-10')]);
    const content = m.toast.mock.calls[0]![0] as (t: { id: string }) => React.ReactElement;
    render(content({ id: 'x' }));
    expect(screen.getByText(/2 pagamentos em Empréstimo Fulana: R\$\s500,00 a menos no saldo/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => expect(m.undo.mock.calls.map(c => c[1])).toEqual(['p-b', 'p-a']));
  });

  it('o recibo só desfaz quando pedido, uma vez, e aceita o que já foi desfeito em Dívidas', async () => {
    const receipt = await linkPaymentsAndNotify('u1', debt(), [pay('a', '2026-07-10'), pay('b', '2026-08-10')]);
    expect(m.undo).not.toHaveBeenCalled();
    expect(receipt?.isOpen()).toBe(true);
    m.undo.mockRejectedValueOnce(new DebtPaymentError('already_undone', 'já')).mockRejectedValueOnce(new DebtPaymentError('unknown', 'Falhou.'));
    await receipt!.undo();
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringContaining('Falhou.'), expect.anything());
    expect(receipt?.isOpen()).toBe(true);
    await Promise.all([receipt!.undo(), receipt!.undo()]);
    expect(m.undo.mock.calls.map(c => c[1])).toEqual(['p-b', 'p-a', 'p-a']);
    expect(receipt?.isOpen()).toBe(false);
  });

  it('nada serve: não grava nem avisa de novo; tudo já usado: diz que a dívida não mudou', async () => {
    await linkPaymentsAndNotify('u1', debt(), [pay('a', '2026-01-10')]);
    expect(m.toast.error).not.toHaveBeenCalled();
    m.used.mockResolvedValue(new Set(['b']));
    await linkPaymentsAndNotify('u1', debt(), [pay('b', '2026-07-10')]);
    expect(m.register).not.toHaveBeenCalled();
    expect(m.toast.error).toHaveBeenCalledWith(expect.stringContaining('não mudou'));
  });
});

describe('DebtLinkField', () => {
  it('separa financiamentos de empréstimos, marca o que parece e diz o que vai mudar', async () => {
    links([]);
    const onChange = vi.fn();
    const debts = [debt(), debt({ id: 'casa', name: 'Imóvel fictício', creditor: 'Banco', category: 'financiamento', fixedPaymentCents: null })];
    const { rerender } = render(<DebtLinkField debts={debts} transaction={tx()} value="" onChange={onChange} />);
    const select = screen.getByLabelText('É pagamento de financiamento ou empréstimo?');
    await waitFor(() => expect(select).toBeEnabled());
    expect(screen.getByRole('group', { name: 'Financiamentos' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Empréstimo Fulana (parece este)' })).toBeInTheDocument();
    fireEvent.change(select, { target: { value: 'd1' } });
    expect(onChange).toHaveBeenCalledWith('d1');
    rerender(<DebtLinkField debts={debts} transaction={tx()} value="d1" onChange={onChange} />);
    expect(screen.getByRole('status')).toHaveTextContent(/Ao salvar: Abate R\$\s250,00 do saldo de R\$\s1\.000,00 e conta como parcela paga/);
  });

  it('já ligado: mostra a dívida em vez do campo', async () => {
    links([{ debt_id: 'd1' }]);
    render(<DebtLinkField debts={[debt()]} transaction={tx()} value="" onChange={vi.fn()} />);
    expect(await screen.findByText(/já abate Empréstimo Fulana/)).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('já pago em Contas a pagar também não abate de novo', async () => {
    links([], [{ origin_transaction_id: 't1' }]);
    render(<DebtLinkField debts={[debt()]} transaction={tx()} value="" onChange={vi.fn()} />);
    expect(await screen.findByText(/já paga uma conta/)).toBeInTheDocument();
  });
});
