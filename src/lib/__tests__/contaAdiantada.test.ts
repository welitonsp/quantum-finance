// Conta paga antes da hora, conta cadastrada e fatura paga: nenhuma pode ser cobrada de novo.
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { categoryGroupLookup } from '../../shared/data/categoryCatalog';
import { isEssentialCost, isFixedCost } from '../costNature';
import { computeCashflowTimeline } from '../cashflowTimeline';
import { invoiceDueInMonth } from '../cardProjection';
import { repeatingTasks, summarizeRecurring } from '../recurringSummary';
import { nextPendingRecurringDueDate, occurrenceRegistered } from '../../features/simulation/recurringDueDate';
import { registeredBillPayments } from '../../features/recurring/detectedBills';

const cents = (n: number) => n as Centavos;
const TODAY = '2026-12-30';
const school: RecurringTask = {
  id: 'escola', description: 'Escola', type: 'saida', category: 'Mensalidade escolar', value: 500, value_cents: cents(50_000),
  dueDay: 5, frequency: 'mensal', active: true, startDate: '2027-01-01',
} as RecurringTask;
const payment = (date: string): Transaction => ({
  id: date, description: 'PIX ESCOLA', type: 'saida', category: 'Mensalidade escolar', date, value_cents: cents(50_000),
} as Transaction);
const history = ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'].map(payment);
const timeline = (tasks: RecurringTask[], transactions: Transaction[] = history) => computeCashflowTimeline({
  currentBalanceCents: cents(1_000_000), transactions, recurringTasks: tasks, cards: [], today: TODAY,
  historyComplete: true, daysAhead: 30,
});
const charges = (days: ReturnType<typeof timeline>, description: string) =>
  days.flatMap(day => day.events).filter(event => event.description.includes(description));

describe('conta cadastrada na projeção', () => {
  it('registrar a de janeiro em dezembro já resolve janeiro', () => {
    expect(occurrenceRegistered({ lastExecutedMonth: '2027-01' }, '2026-12')).toBe(true);
    expect(occurrenceRegistered({ lastExecutedMonth: '2026-12' }, '2027-01')).toBe(false);
    expect(occurrenceRegistered({}, '2027-01')).toBe(false);
    const today = new Date(2026, 11, 30);
    expect(nextPendingRecurringDueDate(today, school)?.getDate()).toBe(5);
    expect(nextPendingRecurringDueDate(today, { ...school, lastExecutedMonth: '2027-01' })).toBeNull();
    expect(charges(timeline([school]), 'Escola')).toHaveLength(1);
    expect(charges(timeline([{ ...school, lastExecutedMonth: '2027-01' }]), 'Escola')).toHaveLength(0);
  });

  it('os pagamentos passados da conta cadastrada saem da média do dia a dia', () => {
    const isBill = registeredBillPayments(history, [school], TODAY);
    expect(history.every(isBill)).toBe(true);
    expect(isBill({ ...payment('2026-12-20'), description: 'MERCADO' })).toBe(false);
    // Com a conta cadastrada, janeiro tem uma cobrança só: a datada, sem a média por cima.
    expect(timeline([school]).slice(-1)[0]?.balanceCents).toBe(950_000);
  });

  it('aplicar em investimento não é gasto médio', () => {
    const invest = history.map(tx => ({ ...tx, description: 'APLICACAO CDB', category: 'Investimento' }));
    expect(timeline([], invest).slice(-1)[0]?.balanceCents).toBe(1_000_000);
  });

  it('a que começa no mês que vem já entra no custo por mês; a de uma vez só e a encerrada, não', () => {
    const once = { ...school, id: 'uma', startDate: '2027-01-05', endDate: '2027-01-05' };
    const ended = { ...school, id: 'fim', startDate: '2026-01-01', endDate: '2026-11-30' };
    const summary = summarizeRecurring(repeatingTasks([school, once, ended], TODAY), new Date(2026, 11, 30));
    expect(summary).toMatchObject({ despesaMensalCents: 50_000, despesasAtivas: 1 });
  });
});

describe('fatura no calendário', () => {
  const card = { id: 'c1', closingDay: 28, dueDay: 5 };
  const purchase = { ...payment('2026-12-10'), cardId: 'c1' } as Transaction;
  it('só a fatura com pagamento ligado e sem sobra está paga', () => {
    const paid = { ...payment('2026-12-30'), id: 'pg', cardId: 'c1', paidInvoiceMonth: '2026-11' } as Transaction;
    expect(invoiceDueInMonth(card, '2027-01', [purchase], TODAY)).toEqual({ competencia: '2026-11', dueDateISO: '2027-01-05', paid: false });
    expect(invoiceDueInMonth(card, '2027-01', [purchase, paid], TODAY).paid).toBe(true);
    expect(invoiceDueInMonth(card, '2027-01', [purchase, { ...paid, value_cents: cents(20_000) }], TODAY).paid).toBe(false);
    expect(invoiceDueInMonth(card, '2027-02', [purchase, paid], TODAY).paid).toBe(false);
  });
  it('quando vence depois do fechamento, a fatura é a do próprio mês', () => {
    expect(invoiceDueInMonth({ id: 'c1', closingDay: 5, dueDay: 15 }, '2027-01', [], TODAY).competencia).toBe('2026-12');
  });
});

describe('custo fixo e essencial pelo grupo da categoria', () => {
  it('reconhece as subcategorias, não só os nomes antigos', () => {
    for (const name of ['Gás', 'Mensalidade escolar', 'Moradia']) {
      expect(isFixedCost(name), name).toBe(true);
      expect(isEssentialCost(name), name).toBe(true);
    }
    // A que a pessoa criou vale pelo grupo que ela escolheu.
    const groupOf = categoryGroupLookup([{ name: 'Energia', groupKey: 'casa' }]);
    expect(isFixedCost('Energia')).toBe(false);
    expect(isFixedCost('Energia', groupOf)).toBe(true);
    expect(isFixedCost('Mercado')).toBe(false);
    expect(isEssentialCost('Mercado')).toBe(true);
    expect(isEssentialCost('Restaurantes')).toBe(false);
    expect(isFixedCost(undefined)).toBe(false);
  });
});
