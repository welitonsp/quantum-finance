import { describe, expect, it } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import type { CreditCard, RecurringTask, Transaction } from '../../shared/types/transaction';
import { mapBill } from './bills';
import { addMonths, buildMonthlyDebts, debtFocusMonth, type MonthlyDebtInput } from './monthlyDebt';

// Dados fictícios.
const today = '2026-12-30';
const card = { id: 'c1', name: 'Cartão Aurora', closingDay: 28, dueDay: 5, active: true } as CreditCard;
const debt = {
  id: 'd1', uid: 'u', name: 'Financiamento', creditor: 'Banco', totalCents: 1_200_000, remainingCents: 120_000, interestRate: 0,
  installments: 12, paidInstallments: 9, dueDayOfMonth: 12, startDate: '2026-01-12', category: 'financiamento', active: true, createdAt: '', updatedAt: '',
} as unknown as Debt;
const task = (over: Partial<RecurringTask> = {}) => ({
  id: 't1', description: 'Condomínio', value_cents: 48_000, value: 480, category: 'Moradia', dueDay: 10, active: true, type: 'saida',
  frequency: 'mensal', autoPost: false, startDate: '2026-10-10', ...over,
} as RecurringTask);
let n = 0;
const tx = (over: Partial<Transaction>) => ({
  id: `x${n++}`, type: 'saida', category: 'Educação', source: 'csv', value: 0, ...over,
} as Transaction);
const monthly = (description: string, value_cents: number, day: string) =>
  ['08', '09', '10', '11'].map(m => tx({ description, value_cents: value_cents as Transaction['value_cents'], date: `2026-${m}-${day}` } as Partial<Transaction>));
const bill = (over: Record<string, unknown>) => mapBill({
  kind: 'conta', ref_id: 't1', month: '2027-01', description: 'Condomínio', category: 'Moradia', amount_cents: 48_000,
  due_date: '2027-01-10', status: 'a_vencer', auto_post: false, frequency: 'mensal', ...over,
});
const build = (over: Partial<MonthlyDebtInput> = {}) =>
  buildMonthlyDebts({ today, bills: [], tasks: [], debts: [], cards: [], transactions: [], ...over });
const of = (result: ReturnType<typeof build>, month: string) => result.months.find(m => m.month === month)!;

describe('quanto já deve em cada mês', () => {
  it('no fim do mês destaca o mês que vai começar', () => {
    expect(debtFocusMonth('2026-12-24')).toBe('2026-12');
    expect(debtFocusMonth('2026-12-25')).toBe('2027-01');
    expect(addMonths('2026-12', -12)).toBe('2025-12');
    const months = build().months.map(m => m.month);
    expect([months[0], months[11], months.length]).toEqual(['2026-12', '2027-11', 12]);
  });

  it('soma cartão, financiamento, conta cadastrada e a escola achada no extrato, cada um uma vez', () => {
    const result = build({
      bills: [
        bill({}),
        bill({ kind: 'cartao', ref_id: 'c1', month: '2026-11', description: card.name, amount_cents: 60_000, due_date: '2027-01-05' }),
        bill({ kind: 'divida', ref_id: 'd1', description: 'Financiamento', amount_cents: 40_000, due_date: '2027-01-12' }),
      ],
      tasks: [task()], debts: [debt], cards: [card],
      transactions: [
        tx({ description: 'LOJA', cardId: 'c1', value_cents: 60_000, date: '2026-12-10' } as Partial<Transaction>),
        ...monthly('PIX ESCOLA MAR', 150_000, '28'),
      ],
    });
    const january = of(result, '2027-01');
    expect(january.groupCents).toEqual({ cartao: 60_000, divida: 40_000, fixa: 48_000, prevista: 150_000 });
    expect(january.totalCents).toBe(298_000);
    expect(january.estimatedCents).toBe(150_000);
    // Depois do alcance do banco, a projeção continua sem repetir janeiro.
    expect(of(result, '2027-02').groupCents).toEqual({ cartao: 0, divida: 40_000, fixa: 48_000, prevista: 150_000 });
  });

  it('a dívida para na última parcela, contando a que já está em aberto', () => {
    const result = build({
      debts: [debt], bills: [bill({ kind: 'divida', ref_id: 'd1', amount_cents: 40_000, due_date: '2027-01-12' })],
    });
    expect(result.months.map(m => m.groupCents.divida)).toEqual([0, 40_000, 40_000, 40_000, 0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it('no SAC a parcela diminui a cada mês e o consignado fica fora', () => {
    const sac = { ...debt, amortization: 'sac', interestRate: 0.01, installments: 100, paidInstallments: 0, remainingCents: 1_000_000 } as Debt;
    const loan = { ...debt, id: 'd2', name: 'Consignado (rubrica 123456)', category: 'emprestimo' } as Debt;
    const result = build({ debts: [sac, loan] });
    expect([of(result, '2027-02').totalCents, of(result, '2027-03').totalCents]).toEqual([20_000, 19_900]);
  });

  it('no valor combinado repete o mesmo valor e termina com o que sobrar', () => {
    const loan = { ...debt, interestRate: 0, installments: 4, paidInstallments: 0, remainingCents: 95_000, fixedPaymentCents: 30_000 } as Debt;
    expect(build({ debts: [loan] }).months.map(m => m.groupCents.divida).filter(Boolean)).toEqual([30_000, 30_000, 30_000, 5_000]);
  });

  it('o Pix que paga a parcela não conta de novo', () => {
    const result = build({ debts: [debt], transactions: monthly('PIX TRANSF PROPRIO', 40_500, '11') });
    expect(result.sameAsDebt).toEqual([{ label: 'PIX TRANSF PROPRIO', debtName: 'Financiamento' }]);
    expect(of(result, '2027-02').groupCents.prevista).toBe(0);
  });

  it('ignora a conta achada que já está cadastrada, que sai no cartão ou que não é conta', () => {
    const school = monthly('ESCOLA MAR', 150_000, '28');
    const total = (over: Partial<MonthlyDebtInput>) => of(build({ transactions: school, ...over }), '2027-02').groupCents.prevista;
    expect(total({})).toBe(150_000);
    expect(total({ tasks: [task({ description: 'Escola Mar' })] })).toBe(0);
    // Cadastrada para começar em março: até lá continua prevista, e depois não conta em dobro.
    const later = build({ transactions: school, tasks: [task({ description: 'Escola Mar', startDate: '2027-03-28', dueDay: 28 })] });
    expect(of(later, '2027-02').groupCents.prevista).toBe(150_000);
    expect(of(later, '2027-03').groupCents.prevista).toBe(0);
    expect(total({ hiddenKeys: [of(build({ transactions: school }), '2027-02').items[0]!.hideKey!] })).toBe(0);
    expect(total({ transactions: school.map(t => ({ ...t, cardId: 'c1' })) })).toBe(0);
  });

  it('o atrasado entra no mês atual; o que está a conferir de antes só é avisado', () => {
    const result = build({
      bills: [
        bill({ due_date: '2026-11-10', month: '2026-11', status: 'atrasada' }),
        bill({ kind: 'cartao', ref_id: 'c1', month: '2026-10', due_date: '2026-11-05', status: 'a_conferir' }),
        bill({ ref_id: 't2', due_date: '2026-12-15', month: '2026-12', status: 'paga', paid_on: '2026-12-15', amount_cents: 10_000 }),
      ],
    });
    const december = of(result, '2026-12');
    expect([december.totalCents, december.paidCents, december.openCents]).toEqual([58_000, 10_000, 48_000]);
    expect(result.uncheckedBefore).toBe(1);
  });

  it('a conta de janeiro paga em dezembro não conta também em dezembro', () => {
    const school = [...monthly('PIX ESCOLA MAR', 150_000, '28'), tx({ description: 'PIX ESCOLA MAR', value_cents: 150_000, date: '2026-12-28' } as Partial<Transaction>)];
    const tasks = [task({ id: 't9', description: 'Mensalidade', category: 'Educação', value_cents: 150_000 as NonNullable<RecurringTask['value_cents']>, startDate: '2027-01-10', lastExecutedMonth: '2027-01' })];
    const paid = (over: Record<string, unknown>) => bill({ ref_id: 't9', amount_cents: 150_000, status: 'paga', paid_on: '2026-12-28', ...over });
    const result = build({ transactions: school, tasks, bills: [paid({})] });
    expect([of(result, '2026-12').totalCents, of(result, '2027-01').paidCents]).toEqual([0, 150_000]);
    // Outra conta, paga no mesmo dia e pelo mesmo valor, não tira a escola de dezembro.
    expect(of(build({ transactions: school, tasks, bills: [paid({ ref_id: 'outra' })] }), '2026-12').paidCents).toBe(150_000);
    // Outro pagamento, em outra data, é outro dinheiro: dezembro continua com o dele.
    expect(of(build({ transactions: school, tasks, bills: [paid({ paid_on: '2026-12-29' })] }), '2026-12').paidCents).toBe(150_000);
  });

  it('conta fixa no cartão cai no vencimento da fatura', () => {
    const result = build({ cards: [card], tasks: [task({ cardId: 'c1', dueDay: 10 })] });
    // 10/01 entra na fatura que fecha em 28/01 e vence em 05/02.
    expect(of(result, '2027-01').totalCents).toBe(0);
    expect(of(result, '2027-02').items[0]).toMatchObject({ dueDate: '2027-02-05', cents: 48_000 });
  });

  it('carnê lançado para frente entra no mês da parcela', () => {
    const result = build({ transactions: [
      tx({ description: 'Sofá', installmentGroupId: 'g', value_cents: 30_000, date: '2027-01-20' } as Partial<Transaction>),
    ] });
    expect(of(result, '2027-01').groupCents.fixa).toBe(30_000);
  });
});
