import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    budgets: [] as Budget[], loading: false,
    addBudget: async () => undefined, updateBudget: async () => undefined, removeBudget: async () => undefined,
  },
}));
vi.mock('./supabase/useBudgetsSupabase', () => ({ useBudgetStoreSupabase: () => store }));

import { useBudgets, prevMonthStr, currentMonthStr, type Budget } from './useBudgets';
import type { Transaction } from '../shared/types/transaction';

const FIXED_NOW = new Date('2026-06-15T12:00:00Z');

let _id = 0;
function tx(over: Record<string, unknown>): Transaction {
  return {
    id: `tx-${++_id}`, description: 'Mov', type: 'saida', category: 'Alimentação',
    value_cents: 0, ...over,
  } as Transaction;
}

/** Limites já gravados, na forma que o armazenamento entrega (centavos). */
function withBudgets(rows: Array<{ id: string; category: string; targetCents: number; month: string; createdAt: number }>) {
  store.budgets = rows.map(({ targetCents, ...row }) => ({
    ...row, period: 'monthly', targetAmountCents: targetCents, targetAmount: targetCents / 100, limitCents: targetCents,
  }) as unknown as Budget);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(FIXED_NOW);
  withBudgets([]);
});
afterEach(() => vi.useRealTimers());

describe('helpers puros', () => {
  it('currentMonthStr usa a data corrente', () => {
    expect(currentMonthStr()).toBe('2026-06');
  });

  it('prevMonthStr calcula o mês anterior e trata virada de ano', () => {
    expect(prevMonthStr('2026-05')).toBe('2026-04');
    expect(prevMonthStr('2026-01')).toBe('2025-12');
  });

  it('prevMonthStr usa fallback de mês quando ausente', () => {
    // '2026' → sem componente de mês → fallback m=1 → mês anterior = dez/2025
    expect(prevMonthStr('2026')).toBe('2025-12');
  });
});

describe('useBudgets — insights', () => {
  it('soma despesas da categoria/mês, exclui pagamento de fatura e calcula vsLastMonth', async () => {
    withBudgets([{ id: 'b1', category: 'Alimentação', targetCents: 100000, month: '2026-05', createdAt: 1 }]);
    const txs = [
      tx({ category: 'Alimentação', value_cents: 80000, date: '2026-05-10' }),
      // pagamento de fatura: excluído
      tx({ category: 'Alimentação', value_cents: 90000, date: '2026-05-11', paidInvoiceMonth: '2026-04' }),
      // outra categoria: excluída
      tx({ category: 'Lazer', value_cents: 99999, date: '2026-05-10' }),
      // mês anterior mesma categoria
      tx({ category: 'Alimentação', value_cents: 40000, date: '2026-04-05' }),
    ];
    const { result } = renderHook(() => useBudgets('u1', txs));
    expect(result.current.insights).toHaveLength(1);
    const ins = result.current.insights[0]!;
    expect(ins.spentCents).toBe(80000);
    expect(ins.status).toBe('warning'); // 80% (mês passado → projeção = gasto)
    expect(ins.prevMonthSpentCents).toBe(40000);
    expect(ins.vsLastMonthPct).toBe(100); // (80000-40000)/40000*100
  });

  it('target 0 e sem histórico: progress clampado e vsLastMonthPct null', async () => {
    withBudgets([{ id: 'b1', category: 'Alimentação', targetCents: 0, month: '2026-05', createdAt: 1 }]);
    const txs = [tx({ category: 'Alimentação', value_cents: 5000, date: '2026-05-10' })];
    const { result } = renderHook(() => useBudgets('u1', txs));
    expect(result.current.insights).toHaveLength(1);
    const ins = result.current.insights[0]!;
    expect(ins.progress).toBe(1);          // clamp com safeTarget=1
    expect(ins.status).toBe('danger');
    expect(ins.vsLastMonthPct).toBeNull();
  });

  it('informa quanto passou do limite, sem parar em 100%', () => {
    withBudgets([{ id: 'b1', category: 'Alimentação', targetCents: 100000, month: '2026-05', createdAt: 1 }]);
    const { result } = renderHook(() => useBudgets('u1', [tx({ category: 'Alimentação', value_cents: 136000, date: '2026-05-10' })]));
    expect(result.current.insights[0]!.usedPct).toBeCloseTo(136);
    expect(result.current.insights[0]!.progress).toBe(1);
  });

  it('projeta o gasto até o fim do mês corrente', async () => {
    withBudgets([{ id: 'b1', category: 'Alimentação', targetCents: 100000, month: '2026-06', createdAt: 1 }]);
    const txs = [tx({ category: 'Alimentação', value_cents: 10000, date: '2026-06-10' })];
    const { result } = renderHook(() => useBudgets('u1', txs));
    expect(result.current.insights).toHaveLength(1);
    // dia 15 de 30 → projeção ≈ 2x o gasto
    expect(result.current.insights[0]!.projectedSpendCents).toBeGreaterThan(10000);
  });

  it('ordena por severidade (danger antes de success)', async () => {
    withBudgets([
      { id: 'ok', category: 'Lazer', targetCents: 100000, month: '2026-05', createdAt: 2 },
      { id: 'bad', category: 'Alimentação', targetCents: 10000, month: '2026-05', createdAt: 1 },
    ]);
    const txs = [
      tx({ category: 'Lazer', value_cents: 1000, date: '2026-05-10' }),        // 1% → success
      tx({ category: 'Alimentação', value_cents: 20000, date: '2026-05-10' }), // 200% → danger
    ];
    const { result } = renderHook(() => useBudgets('u1', txs));
    expect(result.current.insights).toHaveLength(2);
    expect(result.current.insights[0]!.status).toBe('danger');
    expect(result.current.insights[1]!.status).toBe('success');
  });
});

describe('useBudgets — guarda de value_cents', () => {
  it('ignora transações sem value_cents no cálculo de gasto e de mês anterior', async () => {
    withBudgets([{ id: 'b1', category: 'Alimentação', targetCents: 100000, month: '2026-05', createdAt: 1 }]);
    const semValor = (date: string): Transaction => {
      const t = tx({ category: 'Alimentação', date });
      delete (t as { value_cents?: unknown }).value_cents;
      return t;
    };
    const { result } = renderHook(() => useBudgets('u1', [semValor('2026-05-10'), semValor('2026-04-10')]));
    expect(result.current.insights[0]!.spentCents).toBe(0);
    expect(result.current.insights[0]!.prevMonthSpentCents).toBe(0);
  });
});

it('reavalia a projeção sem mudar consumo nem limite quando a cobertura fica completa',()=>{
  withBudgets([{ id:'b', category:'Alimentação', targetCents:100000, month:'2026-06', createdAt:1 }]);
  const rows = ['2025-12','2026-01','2026-02','2026-03','2026-04','2026-05'].flatMap(m=>[
    tx({date:m+'-02',value_cents:60000}),tx({date:m+'-23',value_cents:10000}),
  ]).concat(tx({date:'2026-06-02',value_cents:60000}));
  const { result,rerender } = renderHook((complete:boolean)=>useBudgets('u1',rows,{historyComplete:complete}),{initialProps:false});
  expect(result.current.insights[0]).toMatchObject({projectedSpendCents:120000,status:'danger'});
  rerender(true);
  expect(result.current.insights[0]).toMatchObject({projectedSpendCents:70000,spentCents:60000,remainingCents:40000,projectionWins:3,status:'success'});
});
