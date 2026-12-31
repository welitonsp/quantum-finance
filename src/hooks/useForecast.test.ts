import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { generateInsight, computeMCInputs, useForecast } from './useForecast';
import type { Transaction } from '../shared/types/transaction';

let _id = 0;
function tx(over: Record<string, unknown>): Transaction {
  return {
    id: `tx-${++_id}`,
    description: 'Mov',
    type: 'saida',
    category: 'Outros',
    value_cents: 0,
    ...over,
  } as Transaction;
}

describe('generateInsight', () => {
  const base = {
    survivalRate: 95, ruinProbability: 0, burnRate: 100,
    expectedIncome: 200, balance: 1000, projectedBalance: 900, volatility: 10,
  };

  it('trajetória segura quando survivalRate > 90', () => {
    expect(generateInsight(base)).toMatch(/Trajetória segura/);
  });

  it('atenção quando survivalRate entre 70 e 90', () => {
    expect(generateInsight({ ...base, survivalRate: 80 })).toMatch(/Atenção/);
  });

  it('risco elevado quando survivalRate < 70', () => {
    expect(generateInsight({ ...base, survivalRate: 0, ruinProbability: 100, balance: 100 }))
      .toMatch(/saldo chegar a zero ou ficar negativo/);
  });

  it('acumula alertas: gasta mais que ganha + gastos inconsistentes + saldo negativo + ruína', () => {
    const msg = generateInsight({
      survivalRate: 40,
      ruinProbability: 60,
      burnRate: 300,
      expectedIncome: 200, // burnRate > income
      balance: -50,        // saldo negativo
      projectedBalance: -100,
      volatility: 200,     // 200/300 = 0.66 > 0.4
    });
    expect(msg).toMatch(/gastando mais do que ganha/);
    expect(msg).toMatch(/inconsistentes/);
    expect(msg).toMatch(/saldo atual já está negativo/);
    expect(msg).toMatch(/Alta probabilidade/);
  });

  it('não acusa "gasta mais" quando não há renda (expectedIncome = 0)', () => {
    const msg = generateInsight({ ...base, survivalRate: 95, expectedIncome: 0, burnRate: 500 });
    expect(msg).not.toMatch(/gastando mais/);
  });
});

describe('computeMCInputs', () => {
  const NOW = new Date('2026-06-30T12:00:00Z');

  it('retorna zeros sem transações', () => {
    const r = computeMCInputs([], NOW);
    expect(r).toEqual({ burnRate: 0, expectedIncome: 0, volatility: 0 });
  });

  it('agrega despesa e receita da janela de 30 dias', () => {
    const txs = [
      tx({ date: '2026-06-15', type: 'saida', value_cents: 3000 }),
      tx({ date: '2026-06-10', type: 'entrada', value_cents: 9000 }),
      // fora da janela (antiga): ignorada
      tx({ date: '2026-04-01', type: 'saida', value_cents: 99999 }),
      // futura (> hoje): ignorada
      tx({ date: '2026-07-05', type: 'saida', value_cents: 88888 }),
      // sem value_cents: ignorada
      tx({ date: '2026-06-12', type: 'saida' }),
    ];
    const r = computeMCInputs(txs, NOW);
    expect(r.burnRate).toBe(1);        // 3000/30 = 100 centavos = R$1
    expect(r.expectedIncome).toBe(3);  // 9000/30 = 300 centavos = R$3
    expect(r.volatility).toBeGreaterThan(0);
  });

  it('uses all 30 civil days and excludes tomorrow for local evening forecasts', () => {
    const now = new Date(2026, 11, 10, 22, 30);
    const r = computeMCInputs([
      tx({ date: '2026-11-11', value_cents: 3000 }), // first included day
      tx({ date: '2026-12-11', value_cents: 6000 }), // tomorrow, not yet observed
    ], now);
    expect(r.burnRate).toBe(1);
  });

  it('includes today but excludes the day outside the 30-day window', () => {
    const now = new Date(2026, 11, 10, 22, 30);
    const r = computeMCInputs([
      tx({ date: '2026-11-10', value_cents: 300000 }),
      tx({ date: '2026-12-10', value_cents: 9000 }),
    ], now);
    expect(r.burnRate).toBe(3);
  });

  it('does not include tomorrow\'s income when today has not ended locally', () => {
    const now = new Date(2026, 11, 10, 22, 30);
    const r = computeMCInputs([
      tx({ date: '2026-12-10', type: 'entrada', value_cents: 9000 }),
      tx({ date: '2026-12-11', type: 'entrada', value_cents: 6000 }),
    ], now);
    expect(r.expectedIncome).toBe(3);
  });

  it('keeps yesterday in a separate bucket across the spring clock change', () => {
    // In America/New_York, March 8 had 23 hours.
    const now = new Date(2026, 2, 9, 0, 30);
    const r = computeMCInputs([
      tx({ date: '2026-03-08', value_cents: 3000 }),
      tx({ date: '2026-03-09', value_cents: 6000 }),
    ], now);
    expect(r.burnRate).toBe(3);
  });

  it('transferência entre contas e pagamento de fatura não viram gasto', () => {
    const txs = [
      tx({ date: '2026-06-15', type: 'saida', value_cents: 3000 }),
      tx({ date: '2026-06-16', type: 'transferencia', value_cents: 300000 }),
      tx({ date: '2026-06-20', type: 'saida', value_cents: 50000, paidInvoiceMonth: '2026-05' }),
    ];
    const r = computeMCInputs(txs, NOW);
    expect(r.burnRate).toBe(1); // só os 3000 centavos de consumo
    expect(r.expectedIncome).toBe(0);
  });
});

const NO_DAYS: [] = [];

describe('useForecast (hook)', () => {
  it('o saldo final e o mínimo são os da projeção diária recebida', () => {
    const days = [{ date: '2026-07-01', balanceCents: 4000, events: [] }, { date: '2026-07-02', balanceCents: 9000, events: [] }] as never;
    const { result } = renderHook(() => useForecast([], 100, days));
    expect(result.current).toMatchObject({ finalBalance: 90, minBalance: 40, health: 'warning' });
  });

  it('expõe os inputs Monte Carlo e o forecast determinístico sem lançar', () => {
    const txs = [
      tx({ date: '2026-06-15', type: 'saida', value_cents: 3000 }),
      tx({ date: '2026-06-10', type: 'entrada', value_cents: 9000 }),
    ];
    const { result } = renderHook(() => useForecast(txs, 100000, []));
    expect(typeof result.current.burnRate).toBe('number');
    expect(typeof result.current.expectedIncome).toBe('number');
    expect(typeof result.current.volatility).toBe('number');
    expect(typeof result.current.mcLoading).toBe('boolean');
    // Junto com o resumo da projeção diária
    expect(result.current).toHaveProperty('survivalRate');
    expect(result.current).toHaveProperty('riskLevel');
  });

  it('lida com lista vazia de transações', () => {
    const { result } = renderHook(() => useForecast([], 0, []));
    expect(result.current.burnRate).toBe(0);
    expect(result.current.expectedIncome).toBe(0);
  });
});

describe('useForecast após edição', () => {
  class FakeWorker {
    static instances: FakeWorker[] = [];
    onmessage: ((event: MessageEvent) => void) | null = null;
    onerror: (() => void) | null = null;
    postMessage = vi.fn<(request: { jobId: string }) => void>();
    terminate = vi.fn();
    constructor() { FakeWorker.instances.push(this); }
    complete(p50: number) {
      this.onmessage?.(new MessageEvent('message', { data: {
        type: 'forecast', jobId: this.postMessage.mock.calls[0]?.[0].jobId, success: true,
        p5: p50, p10: p50, p50, p90: p50, p95: p50, survivalRate: 98, ruinProbability: 2,
      } }));
    }
  }

  beforeEach(() => {
    FakeWorker.instances = [];
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-06-30T12:00:00Z'));
    vi.stubGlobal('Worker', FakeWorker);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('reclassifica uma saída em entrada sem mudar id, data ou valor', () => {
    const expense = tx({ date: '2026-06-15', value_cents: 3000 });
    const { result, rerender } = renderHook(
      ({ entry }) => useForecast([entry], 100, NO_DAYS),
      { initialProps: { entry: expense } },
    );
    expect(result.current.burnRate).toBe(1);
    rerender({ entry: { ...expense, type: 'entrada' } });
    expect(result.current.burnRate).toBe(0);
    expect(result.current.expectedIncome).toBe(1);
  });

  it('tira do consumo o lançamento vinculado a uma fatura', () => {
    const expense = tx({ date: '2026-06-15', value_cents: 3000 });
    const { result, rerender } = renderHook(
      ({ entry }) => useForecast([entry], 100, NO_DAYS),
      { initialProps: { entry: expense } },
    );
    expect(result.current.burnRate).toBe(1);
    rerender({ entry: { ...expense, paidInvoiceMonth: '2026-05' } });
    expect(result.current.burnRate).toBe(0);
  });

  it('expõe falha do worker sem tratar fallback como resultado válido', () => {
    const { result, rerender } = renderHook(({ balance }) => useForecast([], balance, NO_DAYS), { initialProps: { balance: 100 } });
    act(() => { vi.advanceTimersByTime(400); });
    const first = FakeWorker.instances[0]!;
    act(() => { first.onerror?.(); });
    expect(result.current.mcLoading).toBe(false);
    expect(result.current.mcError).toBe(true);
    expect(first.terminate).toHaveBeenCalledTimes(1);
    rerender({ balance: 200 });
    expect(result.current.mcError).toBe(false);
    expect(result.current.mcLoading).toBe(true);
    act(() => { vi.advanceTimersByTime(400); });
    act(() => { FakeWorker.instances[1]!.complete(200); });
    expect(result.current.mcError).toBe(false);
    expect(result.current.p50).toBe(200);
  });

  it('rejeita uma resposta com percentis não finitos', () => {
    const { result } = renderHook(() => useForecast([], 100, NO_DAYS));
    act(() => { vi.advanceTimersByTime(400); });
    act(() => { FakeWorker.instances[0]!.complete(Number.NaN); });
    expect(result.current.mcError).toBe(true);
    expect(result.current.mcLoading).toBe(false);
  });

  it('cancela cálculo em execução e ignora resposta atrasada; entradas iguais não agendam de novo', () => {
    const expense = tx({ date: '2026-06-15', value_cents: 3000 });
    const { result, rerender } = renderHook(
      ({ entry }) => useForecast([entry], 100, NO_DAYS, [{ day: 3, amount: -2 }]),
      { initialProps: { entry: expense } },
    );
    act(() => { vi.advanceTimersByTime(400); });
    const first = FakeWorker.instances[0]!;
    expect(first.postMessage).toHaveBeenCalledWith(expect.objectContaining({ burnRate: 1 }));

    const income: Transaction = { ...expense, type: 'entrada' };
    rerender({ entry: income });
    expect(result.current.mcLoading).toBe(true);
    act(() => { vi.advanceTimersByTime(400); });
    const second = FakeWorker.instances[1]!;
    expect(first.terminate).toHaveBeenCalledTimes(1);
    expect(second.postMessage).toHaveBeenCalledWith(expect.objectContaining({ burnRate: 0, expectedIncome: 1 }));

    act(() => { second.complete(130); });
    act(() => { first.complete(70); });
    expect(result.current.p50).toBe(130);
    expect(result.current.mcLoading).toBe(false);
    rerender({ entry: { ...income, category: 'Outra' } });
    act(() => { vi.advanceTimersByTime(400); });
    expect(result.current.p50).toBe(130);
    expect(FakeWorker.instances).toHaveLength(2);

    rerender({ entry: expense });
    expect(result.current.p50).toBe(0);
    expect(result.current.mcLoading).toBe(true);
  });
});
