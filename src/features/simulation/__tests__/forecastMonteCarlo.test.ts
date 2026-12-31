import { describe, it, expect } from 'vitest';
import { runMonteCarloSimulation } from '../forecastMonteCarlo';
import type { ForecastMCInput, ForecastCardLike } from '../forecastMonteCarlo';

describe('runMonteCarloSimulation', () => {
  const baseline: ForecastMCInput = {
    currentBalance: 1000,
    burnRate: 100,
    expectedIncome: 90,
    volatility: 30,
  };

  it('is deterministic — same input yields identical output on every call', () => {
    const a = runMonteCarloSimulation(baseline);
    const b = runMonteCarloSimulation(baseline);
    expect(a).toEqual(b);
    expect(a.p50).toBe(b.p50);
    expect(a.survivalRate).toBe(b.survivalRate);
  });

  it('always returns success: true for finite inputs', () => {
    expect(runMonteCarloSimulation(baseline).success).toBe(true);
  });

  it('returns monotone percentiles p5 <= p10 <= p50 <= p90 <= p95', () => {
    const r = runMonteCarloSimulation(baseline);
    expect(r.p5).toBeLessThanOrEqual(r.p10);
    expect(r.p10).toBeLessThanOrEqual(r.p50);
    expect(r.p50).toBeLessThanOrEqual(r.p90);
    expect(r.p90).toBeLessThanOrEqual(r.p95);
  });

  it('has survivalRate + ruinProbability === 100', () => {
    const r = runMonteCarloSimulation(baseline);
    expect(r.survivalRate + r.ruinProbability).toBe(100);
  });

  it('keeps survivalRate within [0, 100]', () => {
    const r = runMonteCarloSimulation(baseline);
    expect(r.survivalRate).toBeGreaterThanOrEqual(0);
    expect(r.survivalRate).toBeLessThanOrEqual(100);
  });

  it('handles zero volatility internally without crashing', () => {
    const r = runMonteCarloSimulation({ ...baseline, volatility: 0 });
    expect(r.success).toBe(true);
    expect(r.survivalRate + r.ruinProbability).toBe(100);
    expect(r.p5).toBeLessThanOrEqual(r.p95);
  });

  it('reports survivalRate near 100 for a healthy scenario (high income, low burn)', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 10000,
      burnRate: 10,
      expectedIncome: 100,
      volatility: 5,
    });
    expect(r.survivalRate).toBeGreaterThanOrEqual(95);
  });

  it('reports survivalRate near 0 for a ruin scenario (negative start, high burn)', () => {
    const r = runMonteCarloSimulation({
      currentBalance: -5000,
      burnRate: 500,
      expectedIncome: 50,
      volatility: 20,
    });
    expect(r.survivalRate).toBeLessThanOrEqual(5);
  });
});

import { buildForecastEvents } from '../forecastMonteCarlo';
import { computeMCInputs } from '../../../hooks/useForecast';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

describe('projeção com entradas inválidas', () => {
  it.each([Number.NaN, Number.POSITIVE_INFINITY])('rejeita saldo inicial inválido: %s', (currentBalance) => {
    expect(() => runMonteCarloSimulation({ currentBalance, burnRate: 0, expectedIncome: 0, volatility: 0 })).toThrow();
  });

  it('rejeita desvio negativo', () => {
    expect(() => runMonteCarloSimulation({ currentBalance: 100, burnRate: 0, expectedIncome: 0, volatility: -1 })).toThrow();
  });

  it('rejeita estouro da trajetória em vez de retornar risco neutro', () => {
    expect(() => runMonteCarloSimulation({ currentBalance: Number.MAX_VALUE, burnRate: 0, expectedIncome: Number.MAX_VALUE, volatility: 0 })).toThrow();
  });
});

describe('risco diário inclui saldo zero', () => {
  it.each([100, 100.01])('marca risco se a despesa de %s zera ou torna negativo o saldo', (expense) => {
    const result = runMonteCarloSimulation({
      currentBalance: 100, burnRate: 0, expectedIncome: 0, volatility: 0,
      events: [{ day: 3, amount: -expense }, { day: 5, amount: 100 }],
    });
    expect(result.survivalRate).toBe(0);
    expect(result.ruinProbability).toBe(100);
  });

  it('não marca risco quando resta um centavo de saldo em todos os dias', () => {
    const result = runMonteCarloSimulation({
      currentBalance: 100, burnRate: 0, expectedIncome: 0, volatility: 0,
      events: [{ day: 3, amount: -99.99 }, { day: 5, amount: 100 }],
    });
    expect(result.survivalRate).toBe(100);
    expect(result.ruinProbability).toBe(0);
  });
});

describe('projeção sem fluxo de caixa artificial', () => {
  it('preserva todos os percentis quando não há fluxo nem volatilidade', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 1000, burnRate: 0, expectedIncome: 0, volatility: 0,
    });
    expect([r.p5, r.p10, r.p50, r.p90, r.p95]).toEqual([1000, 1000, 1000, 1000, 1000]);
    expect(r.survivalRate).toBe(100);
  });

  it('projeta fluxo determinístico conhecido sem criar dispersão', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 1000, burnRate: 30, expectedIncome: 10, volatility: 0,
      events: [{ day: 10, amount: 500 }],
    });
    expect([r.p5, r.p10, r.p50, r.p90, r.p95]).toEqual([900, 900, 900, 900, 900]);
    expect(r.survivalRate).toBe(100);
  });

  it('não transforma despesa variável em receita quando a média é baixa', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 1000, burnRate: 0, expectedIncome: 0, volatility: 100,
    });
    expect(r.p95).toBeLessThanOrEqual(1000);
    expect(r.p50).toBeLessThan(1000);
  });

  it('preserva o risco de déficit com vencimentos conhecidos e sem ruído', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 500, burnRate: 0, expectedIncome: 0, volatility: 0,
      events: [{ day: 3, amount: -1500 }, { day: 5, amount: 5000 }],
    });
    expect(r.p50).toBe(4000);
    expect(r.survivalRate).toBe(0);
    expect(r.ruinProbability).toBe(100);
  });
});

describe('eventos datados', () => {
  it('aluguel antes do salário: termina positivo, mas fica negativo no meio do mês', () => {
    const semVariavel = { currentBalance: 500, burnRate: 0, expectedIncome: 0, volatility: 0.01 };
    const r = runMonteCarloSimulation({
      ...semVariavel,
      events: [{ day: 3, amount: -1500 }, { day: 5, amount: 5000 }],
    });
    expect(r.p50).toBeGreaterThan(3900);
    expect(r.survivalRate).toBe(0);
    expect(r.ruinProbability).toBe(100);
  });

  it('salário antes do aluguel: sobrevive', () => {
    const r = runMonteCarloSimulation({
      currentBalance: 500, burnRate: 0, expectedIncome: 0, volatility: 0.01,
      events: [{ day: 3, amount: 5000 }, { day: 5, amount: -1500 }],
    });
    expect(r.survivalRate).toBe(100);
  });

  it('ignora eventos fora da janela ou inválidos', () => {
    const base = { currentBalance: 1000, burnRate: 0, expectedIncome: 0, volatility: 0.01 };
    const r = runMonteCarloSimulation({
      ...base,
      events: [{ day: 30, amount: -99999 }, { day: -1, amount: -99999 }, { day: 2, amount: Number.NaN }],
    });
    expect(r).toEqual(runMonteCarloSimulation(base));
  });
});

describe('buildForecastEvents', () => {
  const today = new Date(2026, 1, 20); // 20/02/2026

  it('recorrentes do mês ainda não lançadas e as do mês seguinte, com sinal', () => {
    const ev = buildForecastEvents([
      { active: true, type: 'saida',   frequency: 'mensal', dueDay: 25, value_cents: 150000 },
      { active: true, type: 'entrada', frequency: 'mensal', dueDay: 5,  value_cents: 500000, lastExecutedMonth: '2026-02' },
      { active: false, type: 'saida',  frequency: 'mensal', dueDay: 22, value_cents: 999 },
    ], [], today);
    // aluguel 25/02 (dia 5) e 25/03 (fora: dia 33); salário 05/03 (dia 13)
    expect(ev).toEqual([{ day: 5, amount: -1500 }, { day: 13, amount: 5000 }]);
  });

  it('vencida no mês e não lançada conta como hoje; anual só no mês dela; dia 31 vira fim do mês', () => {
    const ev = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'mensal', dueDay: 10, value_cents: 1000, lastExecutedMonth: '2026-01' },
      { active: true, type: 'saida', frequency: 'anual',  dueDay: 1,  dueMonth: 3, value_cents: 90000, lastExecutedMonth: '2025-03' },
      { active: true, type: 'saida', frequency: 'anual',  dueDay: 1,  dueMonth: 7, value_cents: 50000 },
      { active: true, type: 'saida', frequency: 'mensal', dueDay: 31, value_cents: 2000, lastExecutedMonth: '2026-01' },
    ], [], today);
    expect(ev).toContainEqual({ day: 0, amount: -10 });       // dia 10 vencido
    expect(ev).toContainEqual({ day: 9, amount: -900 });      // IPVA 01/03
    expect(ev).toContainEqual({ day: 8, amount: -20 });       // 31 → 28/02
    expect(ev).toContainEqual({ day: 18, amount: -10 });      // dia 10 de março
    expect(ev.filter(e => e.amount === -20)).toHaveLength(1); // 31/03 fica fora da janela
    expect(ev.find(e => e.amount === -500)).toBeUndefined();  // anual de julho
  });

  it('inclui a recorrência anual no último dia da janela em um terceiro mês', () => {
    const ev = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 3, dueDay: 1, value_cents: 90000 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 3, dueDay: 2, value_cents: 20000 },
    ], [], new Date(2026, 0, 31));
    expect(ev).toEqual([{ day: 29, amount: -900 }]);
  });

  it('não inclui março quando fevereiro bissexto ocupa o último dia da janela', () => {
    const ev = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 2, dueDay: 29, value_cents: 2500 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 3, dueDay: 1, value_cents: 90000 },
    ], [], new Date(2028, 0, 31));
    expect(ev).toEqual([{ day: 29, amount: -25 }]);
  });

  it('projeta uma vez por competência sem repetir a recorrência já lançada em janeiro', () => {
    const ev = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'mensal', dueDay: 1, value_cents: 10000, lastExecutedMonth: '2026-01' },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 1, dueDay: 31, value_cents: 90000, lastExecutedMonth: '2026-01' },
    ], [], new Date(2026, 0, 31));
    expect(ev).toEqual([{ day: 1, amount: -100 }, { day: 29, amount: -100 }]);
  });

  it('respeita antecipação e postergação de fim de semana sem mudar competência', () => {
    const events = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 1, dueDay: 31, businessDayRule: 'postergar', value_cents: 10000 },
      { active: true, type: 'entrada', frequency: 'anual', dueMonth: 2, dueDay: 1, businessDayRule: 'antecipar', value_cents: 20000 },
    ], [], new Date(2026, 0, 28));
    expect(events).toEqual([{ day: 2, amount: -100 }, { day: 5, amount: 200 }]);
  });

  it('considera feriados bancários móveis e mantém o vencimento sem ajuste quando não configurado', () => {
    const events = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 2, dueDay: 16, businessDayRule: 'antecipar', value_cents: 10000 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 2, dueDay: 16, businessDayRule: 'postergar', value_cents: 20000 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 2, dueDay: 16, value_cents: 30000 },
    ], [], new Date(2026, 1, 12));
    expect(events).toEqual([{ day: 1, amount: -100 }, { day: 4, amount: -300 }, { day: 6, amount: -200 }]);
  });

  it('aplica feriados fixos e respeita a janela após ajustar o vencimento', () => {
    const events = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 5, dueDay: 1, businessDayRule: 'antecipar', value_cents: 10000 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 5, dueDay: 1, businessDayRule: 'postergar', value_cents: 20000 },
    ], [], new Date(2026, 3, 4));
    // 1º de maio cai na sexta-feira; antecipação não pode sair de maio.
    // As duas regras produzem 4 de maio, fora da janela que termina em 3 de maio.
    expect(events).toEqual([]);
  });

  it('mantém o dia 31 limitado ao mês e trata feriado da Consciência Negra', () => {
    const events = buildForecastEvents([
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 11, dueDay: 20, businessDayRule: 'postergar', value_cents: 10000 },
      { active: true, type: 'saida', frequency: 'anual', dueMonth: 11, dueDay: 31, businessDayRule: 'antecipar', value_cents: 20000 },
    ], [], new Date(2026, 10, 19));
    expect(events).toEqual([{ day: 4, amount: -100 }, { day: 11, amount: -200 }]);
  });

  const cardInvoice = (
    netCents: number,
    dueDateISO: string | null,
    status: ForecastCardLike['metrics']['invoicePaymentOptions'][number]['status'] = 'open',
  ): ForecastCardLike => ({ metrics: { invoicePaymentOptions: [{ netCents: netCents as Centavos, dueDateISO, status }] } });

  it('usa a data da fatura aberta dentro da janela, preservando seus centavos', () => {
    const ev = buildForecastEvents([], [
      cardInvoice(80001, '2026-03-04'),
      cardInvoice(0, '2026-02-23'),
      cardInvoice(5000, '2026-04-06'),
      cardInvoice(12001, '2026-03-21'), // dia 29
      cardInvoice(12002, '2026-03-22'), // dia 30, fora da janela
      cardInvoice(12003, '2026-02-20'), // hoje
      cardInvoice(12004, '2026-02-19'), // passado
    ], today);
    expect(ev).toEqual([{ day: 0, amount: -120.03 }, { day: 12, amount: -800.01 }, { day: 29, amount: -120.01 }]);
  });

  it('inclui a fatura fechada que ainda não venceu, e não a que já passou do vencimento', () => {
    expect(buildForecastEvents([], [
      cardInvoice(5000, '2026-02-25', 'closed'),
      cardInvoice(5000, '2026-02-25', 'past-due-date'),
    ], today)).toEqual([expect.objectContaining({ amount: -50 })]);
  });

  it('conta registrada um mês à frente não é cobrada de novo', () => {
    const base = { id: 'r1', description: 'Escola', type: 'saida', dueDay: 25, active: true, frequency: 'mensal', value_cents: 5000 };
    expect(buildForecastEvents([{ ...base, lastExecutedMonth: '2026-04' }] as never, [], today)).toEqual([]);
    expect(buildForecastEvents([base] as never, [], today)).toHaveLength(1);
  });

  it('não inventa vencimento', () => {
    const ev = buildForecastEvents([], [
      cardInvoice(5000, '2026-02-30'),
      cardInvoice(5000, null),
    ], today);
    expect(ev).toEqual([]);
  });
});

describe('computeMCInputs com eventos', () => {
  const now = new Date('2026-02-20T12:00:00Z');
  const tx = (over: Partial<Transaction>): Transaction =>
    ({ id: Math.random().toString(), description: 'x', type: 'saida', category: 'Outros', date: '2026-02-10', value: 0, value_cents: 3000, ...over }) as Transaction;

  it('tira recorrentes, faturas e compras no cartão da média diária', () => {
    const txs = [
      tx({}),
      tx({ isRecurring: true, value_cents: 150000 as Centavos }),
      tx({ cardId: 'c1', value_cents: 60000 as Centavos }),
      tx({ cardId: 'c1', paidInvoiceMonth: '2026-01', value_cents: 60000 as Centavos }),
    ];
    expect(computeMCInputs(txs, now, { excludeScheduled: true }).burnRate).toBe(1);
    expect(computeMCInputs(txs, now).burnRate).toBeGreaterThan(1);
  });
});
