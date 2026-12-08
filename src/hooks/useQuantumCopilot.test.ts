import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import { toCentavos } from '../shared/types/money';
import { computeCopilotInsights, useQuantumCopilot } from './useQuantumCopilot';

const expense: Transaction = {
  id: 'despesa-sintetica', type: 'saida', category: 'Outros', description: 'Gasto fictício',
  date: '2026-06-10', value_cents: toCentavos(3000), schemaVersion: 2,
};

describe('fontes da estimativa local de caixa', () => {
  beforeEach(() => vi.setSystemTime(new Date(2026, 5, 15, 12)));
  afterEach(() => vi.useRealTimers());

  it('calcula o ritmo só com extrato e saldo confirmados', () => {
    const { result, rerender } = renderHook(({ balance, historyReady }: { balance: number | null; historyReady: boolean }) =>
      useQuantumCopilot({ uid: 'ficticio', transactions: [expense], recurringTasks: [], timeRange: '30d',
        historyReady, recurringReady: true, balance }),
    { initialProps: { balance: null as number | null, historyReady: true } });
    expect(result.current.insights).toEqual([]);
    rerender({ balance: 1000, historyReady: false });
    expect(result.current.insights).toEqual([]);
    rerender({ balance: 1000, historyReady: true });
    expect(result.current.insights).toEqual([expect.objectContaining({
      title: 'Ritmo de uso do caixa',
      body: expect.stringMatching(/saldo atual cobriria cerca de 5 dias sem novas entradas/),
    })]);
  });
});

function gasto(date: string, value: number): Transaction {
  return { ...expense, id: date, date, value_cents: toCentavos(value) };
}

function weeklyInsight(transactions: Transaction[]) {
  return computeCopilotInsights(transactions, [], null).find(insight => insight.id === 'week-delta');
}

describe('comparação entre semanas encerradas', () => {
  afterEach(() => vi.useRealTimers());

  it('compara segunda a domingo, atravessa o ano e ignora a semana em curso', () => {
    vi.setSystemTime(new Date(2027, 0, 4, 12));
    expect(weeklyInsight([
      gasto('2026-12-20', 5000), // domingo fora das duas semanas
      gasto('2026-12-21', 100.10),
      gasto('2026-12-27', 100.90),
      gasto('2026-12-28', 50.25),
      gasto('2027-01-03', 50.25),
      gasto('2027-01-04', 1), // segunda da semana em curso
    ])).toMatchObject({
      severity: 'positive',
      metric: '-50%',
      body: expect.stringMatching(/28\/12\/2026 a 03\/01\/2027.*21\/12\/2026 a 27\/12\/2026/s),
    });
  });

  it('não elogia a semana em andamento quando as duas semanas encerradas são iguais', () => {
    vi.setSystemTime(new Date(2026, 5, 21, 12)); // domingo ainda em curso
    expect(weeklyInsight([
      gasto('2026-06-01', 200),
      gasto('2026-06-14', 200),
      gasto('2026-06-15', 1),
      gasto('2026-06-21', 1),
    ])).toBeUndefined();
  });

  it('preserva a sinalização de aumento e não compara sem base anterior', () => {
    vi.setSystemTime(new Date(2026, 5, 22, 12));
    expect(weeklyInsight([gasto('2026-06-14', 100), gasto('2026-06-21', 140)])).toMatchObject({
      severity: 'warning',
      metric: '+40%',
    });
    expect(weeklyInsight([gasto('2026-06-21', 140), gasto('2026-06-22', 1)])).toBeUndefined();
  });
});
