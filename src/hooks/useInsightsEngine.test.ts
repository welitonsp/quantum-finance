import { renderHook } from '@testing-library/react';
import { describe, it, expect, vi } from 'vitest';
import {
  buildYearMonth,
  filterByMonth,
  computeTopExpenses,
  computeTrend,
  detectAnomalies,
  buildSuggestions,
  comparablePeriods,
  useInsightsEngine,
} from './useInsightsEngine';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

function makeTx(overrides: Partial<Transaction> & { id: string }): Transaction {
  return {
    uid: 'u1',
    type: 'saida',
    description: 'Test',
    category: 'alimentação',
    value_cents: 10000 as Centavos,
    date: '2026-06-15',
    source: 'manual',
    account: 'conta_corrente',
    isDeleted: false,
    descriptionLower: 'test',
    createdAt: '2026-06-15',
    updatedAt: '2026-06-15',
    _lastOpId: 'op1',
    ...overrides,
  };
}

describe('buildYearMonth', () => {
  it('formats single-digit month with leading zero', () => {
    expect(buildYearMonth(2026, 6)).toBe('2026-06');
  });
  it('formats December correctly', () => {
    expect(buildYearMonth(2025, 12)).toBe('2025-12');
  });
});

describe('filterByMonth', () => {
  const txs: Transaction[] = [
    makeTx({ id: '1', date: '2026-06-01' }),
    makeTx({ id: '2', date: '2026-05-31' }),
    makeTx({ id: '3', date: '2026-06-30' }),
  ];

  it('returns only transactions from the given month', () => {
    const result = filterByMonth(txs, 2026, 6);
    expect(result.map(t => t.id)).toEqual(['1', '3']);
  });

  it('returns empty for month with no transactions', () => {
    expect(filterByMonth(txs, 2026, 7)).toHaveLength(0);
  });
});

describe('computeTopExpenses', () => {
  const txs: Transaction[] = [
    makeTx({ id: '1', category: 'moradia',     value_cents: 300000 as Centavos }),
    makeTx({ id: '2', category: 'alimentação', value_cents: 100000 as Centavos }),
    makeTx({ id: '3', category: 'alimentação', value_cents:  50000 as Centavos }),
    makeTx({ id: '4', category: 'lazer',       value_cents:  80000 as Centavos }),
    makeTx({ id: '5', type: 'entrada',         value_cents: 500000 as Centavos }),
  ];

  it('returns expenses sorted by total descending', () => {
    const result = computeTopExpenses(txs);
    expect(result[0]!.category).toBe('moradia');
    expect(result[1]!.category).toBe('alimentação');
  });

  it('aggregates category totals correctly', () => {
    const result = computeTopExpenses(txs);
    const alim = result.find(r => r.category === 'alimentação');
    expect(alim?.totalCents).toBe(150000);
    expect(alim?.count).toBe(2);
  });

  it('excludes income transactions', () => {
    const result = computeTopExpenses(txs);
    expect(result.every(r => r.category !== undefined)).toBe(true);
    expect(result.map(r => r.totalCents).every(v => v > 0)).toBe(true);
  });

  it('computes share summing to ≤ 1', () => {
    const result = computeTopExpenses(txs);
    const total = result.reduce((s, r) => s + r.share, 0);
    expect(total).toBeLessThanOrEqual(1.001);
  });
});

describe('computeTrend', () => {
  const makeMonthTxs = (expCents: number, incCents: number): Transaction[] => [
    makeTx({ id: 'e', type: 'saida',   value_cents: expCents as Centavos }),
    makeTx({ id: 'i', type: 'entrada', value_cents: incCents as Centavos }),
  ];

  it('detects spending_up when expenses increase >5%', () => {
    const curr = makeMonthTxs(120000, 200000);
    const prev = makeMonthTxs(100000, 200000);
    const trend = computeTrend(curr, prev);
    expect(trend?.type).toBe('spending_up');
    expect(trend?.ratio).toBeCloseTo(0.2, 2);
  });

  it('detects spending_down when expenses decrease >5%', () => {
    const curr = makeMonthTxs(80000, 200000);
    const prev = makeMonthTxs(100000, 200000);
    const trend = computeTrend(curr, prev);
    expect(trend?.type).toBe('spending_down');
  });

  it('returns null when change is within 5%', () => {
    const curr = makeMonthTxs(103000, 200000);
    const prev = makeMonthTxs(100000, 200000);
    expect(computeTrend(curr, prev)).toBeNull();
  });
});

describe('detectAnomalies', () => {
  it('flags transaction much larger than category average', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', category: 'alimentação', value_cents:  10000 as Centavos }),
      makeTx({ id: '2', category: 'alimentação', value_cents:  12000 as Centavos }),
      makeTx({ id: '3', category: 'alimentação', value_cents:  11000 as Centavos }),
      makeTx({ id: '4', category: 'alimentação', value_cents: 100000 as Centavos }),
    ];
    const anomalies = detectAnomalies(txs, 3);
    expect(anomalies).toHaveLength(1);
    expect(anomalies[0]!.transactionId).toBe('4');
    expect(anomalies[0]!.multiplier).toBeGreaterThanOrEqual(3);
  });

  it('returns empty when no anomaly', () => {
    const txs: Transaction[] = [
      makeTx({ id: '1', value_cents: 10000 as Centavos }),
      makeTx({ id: '2', value_cents: 11000 as Centavos }),
    ];
    expect(detectAnomalies(txs, 3)).toHaveLength(0);
  });
});

describe('buildSuggestions', () => {
  it('returns at least one suggestion always', () => {
    const suggestions = buildSuggestions([], null, []);
    expect(suggestions.length).toBeGreaterThan(0);
  });

  it('returns high-priority suggestion for spending_up >15%', () => {
    const trend = {
      type: 'spending_up' as const,
      currentCents: 120000 as Centavos,
      previousCents: 100000 as Centavos,
      ratio: 0.2,
    };
    const suggestions = buildSuggestions([], trend, []);
    expect(suggestions.some(s => s.priority === 'high')).toBe(true);
  });
});

describe('comparablePeriods', () => {
  const txs = [
    makeTx({ id: 'd1', type: 'entrada', date: '2026-12-01' }),
    makeTx({ id: 'd20', type: 'entrada', date: '2026-12-20' }),   // agendado
    makeTx({ id: 'n1', type: 'entrada', date: '2026-11-02' }),
    makeTx({ id: 'n15', type: 'entrada', date: '2026-11-15' }),
  ];

  it('mês corrente: compara até o mesmo dia nos dois meses', () => {
    const r = comparablePeriods(txs, 2026, 12, { y: 2026, m: 12, d: 2 });
    expect(r.current.map(t => t.id)).toEqual(['d1']);
    expect(r.previous.map(t => t.id)).toEqual(['n1']);
  });

  it('mês passado: compara meses inteiros', () => {
    const r = comparablePeriods(txs, 2026, 12, { y: 2027, m: 1, d: 5 });
    expect(r.current.map(t => t.id)).toEqual(['d1', 'd20']);
    expect(r.previous.map(t => t.id)).toEqual(['n1', 'n15']);
  });

  it('não acusa queda de receita no início do mês quando o ritmo é igual', () => {
    const r = comparablePeriods(txs, 2026, 12, { y: 2026, m: 12, d: 2 });
    const trend = computeTrend(r.current, r.previous);
    expect(trend?.type).not.toBe('income_down');
  });
});

describe('useInsightsEngine: janela dos alertas locais', () => {
  const seen = ['01', '02', '03'].map(day =>
    makeTx({ id: `compra-${day}`, date: `2026-12-${day}`, value_cents: 10101 as Centavos }));
  const planned = makeTx({ id: 'agendado', date: '2026-12-20', value_cents: 990000 as Centavos });
  const previous = ['01', '02', '03'].map(day =>
    makeTx({ id: `anterior-${day}`, date: `2026-11-${day}`, value_cents: 10101 as Centavos }));
  const txs = [...seen, planned, ...previous];

  it('usa apenas lançamentos até hoje para tendência, categorias e avisos', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 3, 12));
      const { result } = renderHook(() => useInsightsEngine(txs, 2026, 12));
      expect(result.current).toMatchObject({
        trend: null,
        topExpenses: [{ category: 'alimentação', totalCents: 30303, count: 3 }],
        anomalies: [],
      });
      expect(result.current.suggestions.map(s => s.id)).not.toContain('anomaly_agendado');
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserva o mês selecionado inteiro quando ele já encerrou', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2027, 0, 3, 12));
      const { result } = renderHook(() => useInsightsEngine(txs, 2026, 12));
      expect(result.current).toMatchObject({
        trend: { type: 'spending_up', currentCents: 1020303, previousCents: 30303 },
        topExpenses: [{ category: 'alimentação', totalCents: 1020303, count: 4 }],
        anomalies: [{ transactionId: 'agendado' }],
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('classificação do orçamento nos alertas locais', () => {
  const compra = makeTx({ id: 'compra', value_cents: 10001 as Centavos });
  const aporte = makeTx({ id: 'aporte', category: 'Investimento', value_cents: 990000 as Centavos });
  const resgate = makeTx({ id: 'resgate', type: 'receita', description: 'Resgate CDB', value_cents: 450000 as Centavos });
  const transferencia = makeTx({ id: 'transferencia', type: 'transferencia', value_cents: 82000 as Centavos });
  const fatura = makeTx({ id: 'fatura', paidInvoiceMonth: '2026-06', value_cents: 40000 as Centavos });
  const renda = makeTx({ id: 'salario', type: 'entrada', description: 'Salário', value_cents: 100000 as Centavos });
  const rendimento = makeTx({
    id: 'rendimento', type: 'receita', description: 'REND PAGO APLIC AUT', value_cents: 12345 as Centavos,
  });
  const movimentos = [aporte, resgate, transferencia, fatura];

  it('soma a compra, não o aporte, a transferência ou o pagamento da fatura', () => {
    expect(computeTopExpenses([compra, renda, rendimento, ...movimentos])).toEqual([
      { category: 'alimentação', totalCents: 10001, count: 1, share: 1 },
    ]);
  });

  it('não acusa mudança por movimentação de patrimônio, mas preserva salário e rendimento', () => {
    const base = [compra, renda];
    expect(computeTrend([...base, ...movimentos], base)).toBeNull();
    expect(computeTrend([...base, ...movimentos, rendimento], base)).toMatchObject({
      type: 'income_up', currentCents: 112345, previousCents: 100000,
    });
  });

  it('não confunde um aporte fora do padrão com uma compra fora do padrão', () => {
    const gastos = [1, 2, 3].map(i => ({ ...compra, id: `gasto-${i}` }));
    const outrosAportes = [1, 2, 3].map(i => ({ ...aporte, id: `aporte-${i}`, value_cents: 20000 as Centavos }));
    const compraAtipica = { ...compra, id: 'compra-atipica', value_cents: 300000 as Centavos };
    const out = detectAnomalies([...gastos, ...outrosAportes, compraAtipica, ...movimentos]);
    expect(out.map(item => item.transactionId)).toEqual(['compra-atipica']);
    expect(buildSuggestions([], null, out).map(item => item.id)).toEqual(['anomaly_compra-atipica']);
  });
});
