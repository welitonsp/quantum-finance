import { describe, it, expect } from 'vitest';
import { computeCashflowTimeline, firstNegativeDate } from '../cashflowTimeline';
import type { DailyBalance } from '../cashflowTimeline';
import type { Transaction, RecurringTask } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';

const cents = (n: number): Centavos => n as Centavos;

let seq = 0;
function tx(overrides: Partial<Omit<Transaction, 'value_cents'>> & { value_cents?: number }): Transaction {
  seq += 1;
  const { value_cents, ...rest } = overrides;
  return {
    id: `tx-${seq}`,
    description: 'Descrição',
    date: '2026-07-09',
    value_cents: cents(value_cents ?? 10000),
    type: 'saida',
    category: 'Outros',
    ...rest,
  } as Transaction;
}

function recurringTask(overrides: Partial<Omit<RecurringTask, 'value_cents'>> & { value_cents?: number }): RecurringTask {
  const { value_cents, ...rest } = overrides;
  return {
    id: `rt-${seq++}`,
    description: 'Recorrente',
    value: 50,
    value_cents: cents(value_cents ?? 5000),
    category: 'Assinaturas',
    dueDay: 15,
    active: true,
    type: 'saida',
    frequency: 'mensal',
    ...rest,
  };
}

const TODAY = '2026-07-09';

describe('computeCashflowTimeline', () => {
  it('retorna 90 dias por padrão com saldo estável quando não há eventos', () => {
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [],
      today: TODAY,
    });
    expect(result).toHaveLength(90);
    // Sem eventos e sem renda histórica → saldo constante
    expect(result[0]!.balanceCents).toBe(100000);
    expect(result[89]!.balanceCents).toBe(100000);
  });

  it('respeitia daysAhead customizado', () => {
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(50000),
      transactions: [],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 7,
    });
    expect(result).toHaveLength(7);
  });

  it('o primeiro dia do resultado é today + 1', () => {
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 3,
    });
    expect(result[0]!.date).toBe('2026-07-10');
    expect(result[1]!.date).toBe('2026-07-11');
    expect(result[2]!.date).toBe('2026-07-12');
  });

  it('parcela futura (installment) reduz o saldo na data exata', () => {
    const installDate = '2026-07-20';
    const installTx = tx({ date: installDate, value_cents: 20000, type: 'saida', installmentGroupId: 'grp-1' });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [installTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 30,
    });
    const dayBefore = result.find(d => d.date === '2026-07-19')!;
    const dayOf    = result.find(d => d.date === installDate)!;
    expect(dayBefore.balanceCents).toBe(100000);
    expect(dayOf.balanceCents).toBe(80000);
    expect(dayOf.events).toHaveLength(1);
    expect(dayOf.events[0]!.type).toBe('installment');
    expect(dayOf.events[0]!.direction).toBe('out');
  });

  it('parcela com isDeleted:true não impacta o saldo', () => {
    const installTx = tx({ date: '2026-07-20', value_cents: 20000, type: 'saida', installmentGroupId: 'grp-1', isDeleted: true });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [installTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 30,
    });
    const dayOf = result.find(d => d.date === '2026-07-20')!;
    expect(dayOf.balanceCents).toBe(100000);
    expect(dayOf.events).toHaveLength(0);
  });

  it('recorrente mensal de saída aparece na data correta e reduz o saldo', () => {
    // TODAY = 09/07, dueDay 15 → próxima ocorrência = 15/07
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [recurringTask({ dueDay: 15, value_cents: 5000, type: 'saida' })],
      today: TODAY,
      daysAhead: 30,
    });
    const dayOf = result.find(d => d.date === '2026-07-15')!;
    expect(dayOf).toBeDefined();
    expect(dayOf.events.some(e => e.type === 'recurring' && e.direction === 'out')).toBe(true);
    expect(dayOf.balanceCents).toBe(95000);
  });

  it('recorrente mensal de entrada aumenta o saldo na data correta', () => {
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(50000),
      transactions: [],
      recurringTasks: [recurringTask({ dueDay: 15, value_cents: 10000, type: 'entrada' })],
      today: TODAY,
      daysAhead: 30,
    });
    const dayOf = result.find(d => d.date === '2026-07-15')!;
    expect(dayOf.balanceCents).toBe(60000);
    expect(dayOf.events[0]!.direction).toBe('in');
  });

  it('recorrente com active:false é completamente ignorado', () => {
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [recurringTask({ dueDay: 15, active: false })],
      today: TODAY,
      daysAhead: 30,
    });
    const dayOf = result.find(d => d.date === '2026-07-15')!;
    expect(dayOf.events).toHaveLength(0);
    expect(dayOf.balanceCents).toBe(100000);
  });

  it('recorrente anual com dueMonth fora da janela não dispara', () => {
    // Hoje = julho/2026, janela 90 dias ≈ até outubro; anual dispara em dezembro
    const annual = recurringTask({ frequency: 'anual', dueMonth: 12, dueDay: 10, value_cents: 50000 });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [annual],
      today: TODAY,
      daysAhead: 90,
    });
    const hasRecurring = result.some(d => d.events.some(e => e.type === 'recurring'));
    expect(hasRecurring).toBe(false);
  });

  it('incomeScenario optimistic produz saldo maior que pessimistic dada renda histórica', () => {
    // Transação de entrada nos últimos 90 dias → gera daily income projection
    const historicIncome = tx({ date: '2026-06-01', value_cents: 900000, type: 'entrada' });
    const pessimistic = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [historicIncome],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 1,
      incomeScenario: 'pessimistic',
    });
    const optimistic = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [historicIncome],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 1,
      incomeScenario: 'optimistic',
    });
    expect(optimistic[0]!.balanceCents).toBeGreaterThan(pessimistic[0]!.balanceCents);
  });
});

describe('computeCashflowTimeline — branches adicionais', () => {
  it('recorrente sem frequency (undefined) é tratado como mensal', () => {
    const task = {
      ...recurringTask({ dueDay: 15, value_cents: 5000, type: 'saida' }),
      frequency: undefined,
    } as unknown as RecurringTask;
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [task],
      today: TODAY,
      daysAhead: 30,
    });
    const day15 = result.find(d => d.date === '2026-07-15')!;
    expect(day15.events.some(e => e.type === 'recurring')).toBe(true);
  });

  it('recorrente mensal com dueDay já passado este mês dispara no mês seguinte', () => {
    // dueDay=5, TODAY=09/jul → clampedDay(5) <= fd(9) → próxima = 2026-08-05
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [recurringTask({ dueDay: 5, value_cents: 3000, type: 'saida' })],
      today: TODAY,
      daysAhead: 60,
    });
    expect(result.find(d => d.date === '2026-07-05')).toBeUndefined();
    const aug5 = result.find(d => d.date === '2026-08-05')!;
    expect(aug5.events.some(e => e.type === 'recurring')).toBe(true);
  });

  it('recorrente mensal em dezembro com dueDay passado wrapa para janeiro do ano seguinte', () => {
    // TODAY=2026-12-20, dueDay=15 → clampedDay(15) <= fd(20) → nm=1, ny=2027 → 2027-01-15
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [recurringTask({ dueDay: 15, value_cents: 5000 })],
      today: '2026-12-20',
      daysAhead: 60,
    });
    const jan15 = result.find(d => d.date === '2027-01-15');
    expect(jan15).toBeDefined();
    expect(jan15!.events.some(e => e.type === 'recurring')).toBe(true);
  });

  it('recorrente anual com dueMonth já passado neste ano dispara no próximo ano', () => {
    // TODAY=jul/2026, dueMonth=3 → thisYearDate=2026-03-10 <= 2026-07-09 → 2027-03-10
    const annual = recurringTask({ frequency: 'anual', dueMonth: 3, dueDay: 10, value_cents: 50000 });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [annual],
      today: TODAY,
      daysAhead: 400,
    });
    const mar2027 = result.find(d => d.date === '2027-03-10')!;
    expect(mar2027).toBeDefined();
    expect(mar2027.events.some(e => e.type === 'recurring')).toBe(true);
  });

  it('recorrente anual sem dueMonth (undefined) usa mês 1 (janeiro)', () => {
    // dueMonth ?? 1 → janeiro; 2026-01-15 <= today → 2027-01-15
    // dueMonth is not included in helper defaults → will be undefined at runtime
    const annual = recurringTask({ frequency: 'anual', dueDay: 15, value_cents: 50000 });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [],
      recurringTasks: [annual],
      today: TODAY,
      daysAhead: 400,
    });
    const jan2027 = result.find(d => d.date === '2027-01-15')!;
    expect(jan2027).toBeDefined();
    expect(jan2027.events.some(e => e.type === 'recurring')).toBe(true);
  });

  it("transação de tipo 'transferencia' não conta como renda histórica", () => {
    const transferTx = tx({ date: '2026-06-01', value_cents: 900000, type: 'transferencia' });
    const withTransfer = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [transferTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 1,
    });
    const noTx = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 1,
    });
    expect(withTransfer[0]!.balanceCents).toBe(noTx[0]!.balanceCents);
    expect(withTransfer[0]!.events.some(e => e.type === 'projection')).toBe(false);
  });

  it("transação de tipo 'receita' conta como renda histórica (além de 'entrada')", () => {
    const receitaTx = tx({ date: '2026-06-01', value_cents: 900000, type: 'receita' });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(0),
      transactions: [receitaTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 1,
    });
    expect(result[0]!.events.some(e => e.type === 'projection')).toBe(true);
  });

  it('parcela futura de entrada (type=entrada) eleva o saldo', () => {
    const entradaTx = tx({
      date: '2026-07-20',
      value_cents: 15000,
      type: 'entrada',
      installmentGroupId: 'grp-renda',
    });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(50000),
      transactions: [entradaTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 30,
    });
    const day20 = result.find(d => d.date === '2026-07-20')!;
    expect(day20.balanceCents).toBe(65000);
    expect(day20.events[0]!.direction).toBe('in');
  });

  it('transação futura sem installmentGroupId não é tratada como parcela', () => {
    const regularTx = tx({ date: '2026-07-20', value_cents: 10000, type: 'saida' });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [regularTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 30,
    });
    const day20 = result.find(d => d.date === '2026-07-20')!;
    expect(day20.events.filter(e => e.type === 'installment')).toHaveLength(0);
  });

  it('parcela com date === today não aparece na projeção (getFutureInstallments excluí date <= today)', () => {
    const todayTx = tx({ date: TODAY, value_cents: 10000, type: 'saida', installmentGroupId: 'grp-1' });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [todayTx],
      recurringTasks: [],
      today: TODAY,
      daysAhead: 30,
    });
    const anyInstallment = result.some(d => d.events.some(e => e.type === 'installment'));
    expect(anyInstallment).toBe(false);
  });

  it('recorrente é excluído quando descrição coincide com parcela futura (anti-double-counting)', () => {
    const desc = 'Netflix';
    const installTx = tx({
      date: '2026-07-20',
      value_cents: 3990,
      type: 'saida',
      description: desc,
      installmentGroupId: 'grp-netflix',
    });
    const recTask = recurringTask({ dueDay: 20, value_cents: 3990, type: 'saida', description: desc });
    const result = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: [installTx],
      recurringTasks: [recTask],
      today: TODAY,
      daysAhead: 30,
    });
    const day20 = result.find(d => d.date === '2026-07-20')!;
    expect(day20.events.filter(e => e.type === 'installment')).toHaveLength(1);
    expect(day20.events.filter(e => e.type === 'recurring')).toHaveLength(0);
  });
});

describe('firstNegativeDate', () => {
  it('retorna null quando nenhum dia tem saldo negativo', () => {
    const timeline: DailyBalance[] = [
      { date: '2026-07-10', balanceCents: cents(1000), events: [] },
      { date: '2026-07-11', balanceCents: cents(500),  events: [] },
    ];
    expect(firstNegativeDate(timeline)).toBeNull();
  });

  it('retorna a primeira data com saldo negativo', () => {
    const timeline: DailyBalance[] = [
      { date: '2026-07-10', balanceCents: cents(100),  events: [] },
      { date: '2026-07-11', balanceCents: cents(-1) as Centavos,  events: [] },
      { date: '2026-07-12', balanceCents: cents(-50) as Centavos, events: [] },
    ];
    expect(firstNegativeDate(timeline)).toBe('2026-07-11');
  });

  it('retorna null para timeline vazia', () => {
    expect(firstNegativeDate([])).toBeNull();
  });

  it('ignora dias positivos intermediários e encontra o negativo correto', () => {
    const timeline: DailyBalance[] = [
      { date: '2026-07-10', balanceCents: cents(500),  events: [] },
      { date: '2026-07-11', balanceCents: cents(100),  events: [] },
      { date: '2026-07-12', balanceCents: cents(-10) as Centavos, events: [] },
    ];
    expect(firstNegativeDate(timeline)).toBe('2026-07-12');
  });
});

describe('computeCashflowTimeline — médias sem dupla contagem', () => {
  // 3 meses: salário de R$ 5.000 (gerado pela recorrente) e R$ 4.500 de mercado
  function historico(): Transaction[] {
    const out: Transaction[] = [];
    for (const m of ['09', '10', '11']) {
      out.push(tx({ date: `2026-${m}-05`, type: 'entrada', value_cents: 500000, description: 'Salário', category: 'Salário' }));
      out.push(tx({ date: `2026-${m}-15`, type: 'saida', value_cents: 450000, description: 'Supermercado', category: 'Alimentação' }));
    }
    return out;
  }
  const salario = recurringTask({ description: 'Salário', type: 'entrada', value_cents: 500000, dueDay: 5 });

  it('salário recorrente não entra também na média diária e o gasto variável é projetado', () => {
    const tl = computeCashflowTimeline({
      currentBalanceCents: cents(100000),
      transactions: historico(),
      recurringTasks: [salario],
      today: '2026-12-03',
      daysAhead: 90,
    });
    const final = tl[tl.length - 1]!.balanceCents;
    // realista: 1.000 + 3 × 5.000 − 90 dias de mercado (≈ 4.500/30 por dia) ≈ 2.500
    expect(final).toBeGreaterThan(150000);
    expect(final).toBeLessThan(350000);
    expect(tl[0]!.events.some(e => e.description === 'Renda projetada')).toBe(false);
    expect(tl[0]!.events.some(e => e.direction === 'out' && e.type === 'projection')).toBe(true);
  });

  it('lançamento marcado como recorrente fica fora da média', () => {
    const txs = [tx({ date: '2026-11-10', type: 'saida', value_cents: 300000, isRecurring: true, description: 'Aluguel nov' })];
    const tl = computeCashflowTimeline({
      currentBalanceCents: cents(0), transactions: txs, recurringTasks: [], today: '2026-12-03', daysAhead: 1,
    });
    expect(tl[0]!.events.some(e => e.type === 'projection')).toBe(false);
  });

  it('pagamento de fatura e parcelas passadas não viram gasto médio', () => {
    const txs = [
      tx({ date: '2026-11-10', type: 'saida', value_cents: 300000, paidInvoiceMonth: '2026-10' }),
      tx({ date: '2026-11-12', type: 'saida', value_cents: 50000, installmentGroupId: 'g1' }),
    ];
    const tl = computeCashflowTimeline({
      currentBalanceCents: cents(0), transactions: txs, recurringTasks: [], today: '2026-12-03', daysAhead: 1,
    });
    expect(tl[0]!.balanceCents).toBe(0);
  });

  it('cenário pessimista também aumenta os gastos', () => {
    const txs = [tx({ date: '2026-11-10', type: 'saida', value_cents: 90000 })];
    const run = (incomeScenario: 'pessimistic' | 'median') => computeCashflowTimeline({
      currentBalanceCents: cents(0), transactions: txs, recurringTasks: [], today: '2026-12-03', daysAhead: 30, incomeScenario,
    });
    const last = (tl: DailyBalance[]) => tl[tl.length - 1]!.balanceCents;
    expect(last(run('pessimistic'))).toBeLessThan(last(run('median')));
  });
});

describe('computeCashflowTimeline — cartão na data do pagamento da fatura (lote F)', () => {
  // Fecha dia 29 e vence dia 5, como o PERSONALITE.
  const card = { id: 'card-p', name: 'PERSONALITE', closingDay: 29, dueDay: 5 };
  const day = (timeline: DailyBalance[], date: string) => timeline.find(d => d.date === date);

  it('despesa fixa no cartão sai da conta no vencimento da fatura, não no dia da cobrança', () => {
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(100_000),
      transactions: [],
      recurringTasks: [recurringTask({ description: 'Streaming', dueDay: 15, value_cents: 5_000, cardId: card.id })],
      today: TODAY,
      cards: [card],
    });
    expect(day(timeline, '2026-07-15')!.events).toHaveLength(0);
    expect(day(timeline, '2026-07-15')!.balanceCents).toBe(100_000);
    // Cobrança de 15/07 está na fatura que fecha 29/07 e vence 05/08.
    expect(day(timeline, '2026-08-05')!.events).toEqual([
      { type: 'recurring', description: 'Streaming (no cartão)', amountCents: 5_000, direction: 'out' },
    ]);
    expect(day(timeline, '2026-08-05')!.balanceCents).toBe(95_000);
    expect(day(timeline, '2026-09-05')!.balanceCents).toBe(90_000);
    expect(day(timeline, '2026-10-05')!.balanceCents).toBe(85_000);
  });

  it('fatura em aberto e média de compras no cartão saem no vencimento, não no dia a dia', () => {
    const compra = tx({ description: 'Mercado', date: '2026-07-01', value_cents: 30_000, cardId: card.id });
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(200_000),
      transactions: [compra],
      recurringTasks: [],
      today: TODAY,
      cards: [card],
    });
    // Nenhum gasto diário sai da conta: só há compras no cartão no histórico.
    expect(day(timeline, '2026-07-10')!.balanceCents).toBe(200_000);
    expect(day(timeline, '2026-08-04')!.balanceCents).toBe(200_000);
    // Média de R$ 10,00/dia (R$ 300 em 30 dias). Fatura de 05/08 = R$ 300 já
    // gastos + 19 dias de média (10/07 a 28/07).
    expect(day(timeline, '2026-08-05')!.events).toEqual([
      { type: 'invoice', description: 'Fatura PERSONALITE', amountCents: 49_000, direction: 'out' },
    ]);
    // Fatura de 05/09: 29/07 a 28/08 (31 dias); de 05/10: 29/08 a 28/09 (31 dias).
    expect(day(timeline, '2026-09-05')!.events[0]!.amountCents).toBe(31_000);
    expect(day(timeline, '2026-10-05')!.events[0]!.amountCents).toBe(31_000);
    expect(day(timeline, '2026-10-05')!.balanceCents).toBe(200_000 - 49_000 - 31_000 - 31_000);
  });

  it('estorno no cartão abate a fatura e não entra como dinheiro na conta', () => {
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(100_000),
      transactions: [
        tx({ description: 'Loja', date: '2026-07-02', value_cents: 30_000, cardId: card.id }),
        tx({ description: 'ESTORNO Loja', date: '2026-07-03', value_cents: 30_000, type: 'entrada', cardId: card.id }),
      ],
      recurringTasks: [],
      today: TODAY,
      cards: [card],
    });
    expect(timeline.every(d => d.balanceCents === 100_000)).toBe(true);
    expect(timeline.flatMap(d => d.events)).toHaveLength(0);
  });

  it('parcela no cartão vai na fatura dela, não na data da parcela', () => {
    const parcela = tx({
      description: 'TV 2/10', date: '2026-08-10', value_cents: 20_000, cardId: card.id,
      installmentGroupId: 'g1', installmentIndex: 2, installmentCount: 10,
    });
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(100_000), transactions: [parcela], recurringTasks: [], today: TODAY, cards: [card],
    });
    expect(day(timeline, '2026-08-10')!.events).toHaveLength(0);
    // 10/08 está na janela 29/07–28/08, que vence 05/09.
    const ev = day(timeline, '2026-09-05')!.events.find(e => e.type === 'invoice');
    expect(ev?.amountCents).toBe(20_000);
  });

  it('pagamento de fatura já feito abate a fatura fechada', () => {
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(100_000),
      transactions: [
        // Fatura de junho (29/05–28/06) vence 05/07: já venceu, não entra.
        tx({ description: 'Compra antiga', date: '2026-06-10', value_cents: 50_000, cardId: card.id }),
        tx({ description: 'Pagamento fatura', date: '2026-07-04', value_cents: 50_000, paidInvoiceMonth: '2026-05' }),
      ],
      recurringTasks: [],
      today: TODAY,
      cards: [card],
    });
    // Na fatura de 05/08 entra só a média (R$ 500 / 30 dias, por 19 dias), nada
    // da fatura de junho, que já venceu e foi paga.
    const ev = day(timeline, '2026-08-05')!.events.find(e => e.type === 'invoice');
    expect(ev?.amountCents).toBe(19 * 1_667);
    // O pagamento de fatura não é gasto do dia a dia da conta.
    expect(day(timeline, '2026-07-10')!.balanceCents).toBe(100_000);
  });

  it('sem cartões informados mantém o comportamento antigo (compra no dia a dia)', () => {
    const compra = tx({ description: 'Mercado', date: '2026-07-01', value_cents: 30_000, cardId: card.id });
    const timeline = computeCashflowTimeline({
      currentBalanceCents: cents(200_000), transactions: [compra], recurringTasks: [], today: TODAY,
    });
    expect(day(timeline, '2026-07-10')!.balanceCents).toBe(199_000);
    expect(timeline.flatMap(d => d.events).some(e => e.type === 'invoice')).toBe(false);
  });
});

describe('ritmo semanal do caixa', () => {
  // Hoje é quinta. Todas as sextas anteriores têm saída de R$ 70,01.
  const fridays = Array.from({length:12}, (_,i) => tx({
    date: new Date(Date.UTC(2026,6,9 - 6 - 7*i)).toISOString().slice(0,10),
    value_cents:7001,
  }));
  const base = { today:TODAY, currentBalanceCents:cents(4000), transactions:fridays, recurringTasks:[],
    daysAhead:90, cards:[], historyComplete:true };
  it('antecipa o aperto para sexta sem mudar os fechamentos semanais ou o total em 90 dias',()=>{
    for (const incomeScenario of ['median','optimistic','pessimistic'] as const) {
      const adapted = computeCashflowTimeline({...base,incomeScenario});
      const flat = computeCashflowTimeline({...base,incomeScenario,historyComplete:false});
      expect(firstNegativeDate(adapted)).toBe('2026-07-10');
      expect(firstNegativeDate(flat)! > '2026-07-10').toBe(true);
      expect(adapted[0]!.events[0]?.weekly).toBe(true);
      for (let i=6;i<90;i+=7) expect(adapted[i]!.balanceCents).toBe(flat[i]!.balanceCents);
      expect(adapted[89]!.balanceCents).toBe(flat[89]!.balanceCents);
    }
  });
  it('mantém a média sem caixa apto, semana ausente ou padrão estável',()=>{
    const irregular = fridays.map((t,i)=>i<4 ? {...t,date:new Date(Date.UTC(2026,6,8 - 7*i)).toISOString().slice(0,10)} : t);
    const flat = computeCashflowTimeline({...base,historyComplete:false});
    const withoutCards = {today:TODAY,currentBalanceCents:base.currentBalanceCents,transactions:fridays,recurringTasks:[],historyComplete:true};
    expect(computeCashflowTimeline(withoutCards)).toEqual(flat);
    for (const transactions of [fridays.slice(1),irregular,fridays.map(t=>({...t,isRecurring:true})),
      fridays.map(t=>({...t,cardId:'unknown'}))]) {
      expect(computeCashflowTimeline({...base,transactions}).some(d=>d.events.some(e=>e.weekly))).toBe(false);
    }
  });
  it('ignora o par bancário de Pix no cartão e lançamentos futuros no aprendizado',()=>{
    const extras = [
      tx({source:'ofx',type:'entrada',description:'CRÉDITO LIBERADO PIX',value_cents:99900}),
      tx({source:'ofx',type:'saida',description:'PIX CARTAO',value_cents:99900}),
      tx({date:'2026-07-11',value_cents:700000}),
      tx({isDeleted:true,value_cents:700000}),
    ];
    expect(computeCashflowTimeline({...base,transactions:[...fridays,...extras]})).toEqual(computeCashflowTimeline(base));
  });
  it('inclui recorrência e fatura na última data, sem avançar o horizonte',()=>{
    const result = computeCashflowTimeline({...base, daysAhead:27,
      cards:[{id:'c',closingDay:29,dueDay:5}],
      transactions:[tx({date:'2026-07-02',cardId:'c',value_cents:20000,installmentGroupId:'g'})],
      recurringTasks:[recurringTask({dueDay:5}),recurringTask({dueDay:6})]});
    expect(result[result.length - 1]?.date).toBe('2026-08-05');
    expect(result[result.length - 1]?.events.map(e=>e.type)).toEqual(['recurring','invoice']);
  });
});
