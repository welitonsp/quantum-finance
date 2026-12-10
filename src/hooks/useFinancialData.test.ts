import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';

import { useDashboardData, useFinancialData } from './useFinancialData';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

function tx(over: Partial<Transaction>): Transaction {
  return { id: Math.random().toString(36), description: 'x', type: 'saida', category: 'Outros', date: '2026-03-10', ...over } as Transaction;
}

const c = (n: number) => n as Centavos;

describe('useFinancialData — saldo e totais do mês', () => {
  const txs = [
    tx({ type: 'entrada', value_cents: c(500000), date: '2026-03-05' }),
    tx({ type: 'saida', value_cents: c(12345) }),
    tx({ type: 'transferencia', value_cents: c(100000), fromAccountId: 'a1', toAccountId: 'a2' }),
    tx({ type: 'saida', value_cents: c(80000), paidInvoiceMonth: '2026-02' }),
  ];

  it('transferência entre contas próprias não é despesa nem reduz o saldo', () => {
    const { result } = renderHook(() => useFinancialData(txs, 'geral', 3, 2026));
    const g = result.current.moduleBalances.geral!;
    expect(g.receitas).toBe(5000);
    expect(g.despesas).toBe(123.45);
    expect(g.saldo).toBe(4876.55);
  });

  it('com totais do servidor, usa-os no lugar da soma local', () => {
    const server = { incomeCents: c(900000), expenseCents: c(100000), netAllCents: c(1234500) };
    const { result } = renderHook(() =>
      useFinancialData(txs, 'geral', 3, 2026, [], [], undefined, server));
    const g = result.current.moduleBalances.geral!;
    expect(g.receitas).toBe(9000);
    expect(g.despesas).toBe(1000);
    expect(g.saldo).toBe(12345);
  });

  it('sem totais do servidor (null) mantém a soma local', () => {
    const { result } = renderHook(() =>
      useFinancialData(txs, 'geral', 3, 2026, [], [], undefined, null));
    expect(result.current.moduleBalances.geral!.receitas).toBe(5000);
  });

  it('documenta que o saldo legado já desconta compra futura no cartão, ao contrário do caixa confirmado', () => {
    const rows = [
      tx({ type: 'entrada', date: '2026-03-05', value_cents: c(500_000) }),
      tx({ type: 'saida', cardId: 'card-1', date: '2026-04-15', value_cents: c(100_000) }),
    ];
    const { result } = renderHook(() => ({
      legacy: useFinancialData(rows, 'geral', 3, 2026),
      cash: useFinancialData(rows, 'geral', 3, 2026, [], [], undefined, null, c(500_000)),
    }));
    expect(result.current.legacy.moduleBalances.geral!.saldo).toBe(4000);
    expect(result.current.cash.moduleBalances.geral!.saldo).toBe(5000);
  });

  it('saldo de caixa: contas de ativo de hoje + lançamentos sem conta, sem somar o histórico de novo', () => {
    const accounts = [
      { id: 'a1', name: 'Corrente', type: 'corrente', balance: c(625000), openingBalance: c(300000), openingDate: '2026-03-01' },
      { id: 'a2', name: 'Poupança', type: 'poupanca', balance: c(100000), openingBalance: c(0), openingDate: '2026-03-01' },
      { id: 'a3', name: 'Empréstimo', type: 'divida', balance: c(-200000), openingBalance: c(-200000), openingDate: '2026-03-01' },
    ] as import('../shared/types/transaction').Account[];
    const server = { incomeCents: c(900000), expenseCents: c(100000), netAllCents: c(1234500) };
    const { result } = renderHook(() =>
      useFinancialData(txs, 'geral', 3, 2026, accounts, [], undefined, server, c(18500)));
    const g = result.current.moduleBalances.geral!;
    // 625000 + 100000 + 18500; dívida fica em "dívidas", não no saldo
    expect(g.saldo).toBe(7435);
    expect(g.receitas).toBe(9000);
    expect(g.patrimonio).toBe(5250);
    expect(g.dividas).toBe(2000);
  });
});

describe('useDashboardData — resultado do orçamento e movimento líquido', () => {
  it('alinha totais, categorias e evolução sem tratar aportes ou transferências como consumo', () => {
    const rows = [
      tx({ type: 'entrada', description: 'Salário', value_cents: c(126007) }),
      tx({ type: 'saida', category: 'Alimentação', value_cents: c(31042) }),
      tx({ type: 'entrada', description: 'REND PAGO APLIC AUT MAIS', value_cents: c(2025) }),
      tx({ type: 'saida', description: 'Aplicação CDB', category: 'Investimento', value_cents: c(50000) }),
      tx({ type: 'entrada', description: 'Resgate CDB', category: 'Investimento', value_cents: c(35000) }),
      tx({ type: 'transferencia', category: 'Transferência', value_cents: c(20000) }),
      tx({ type: 'saida', paidInvoiceMonth: '2026-02', value_cents: c(10000) }),
    ];
    const { result } = renderHook(() => ({
      dashboard: useDashboardData(rows, false),
      month: useFinancialData(rows, 'geral', 3, 2026),
    }));
    act(() => result.current.dashboard.setTimeRange('all'));

    expect(result.current.dashboard.kpis).toEqual({
      totalIncome: 1280.32, totalExpense: 310.42, totalBalance: 819.9,
    });
    expect(result.current.dashboard.timelineData).toEqual([
      { date: expect.any(String), income: 1280.32, expense: 310.42 },
    ]);
    expect(result.current.dashboard.categoryData).toMatchObject([{ name: 'Alimentação', value: 310.42 }]);
    expect(result.current.dashboard.categoryData).toHaveLength(1);
    expect(result.current.month.moduleBalances.geral).toMatchObject({
      receitas: 1280.32, despesas: 310.42, saldo: 819.9,
    });
  });

  it('sem consumo ou renda, não cria dias ou categorias artificiais', () => {
    const rows = [
      tx({ type: 'transferencia', value_cents: c(10000) }),
      tx({ type: 'saida', category: 'Investimento', value_cents: c(20000) }),
    ];
    const { result } = renderHook(() => useDashboardData(rows, false));
    act(() => result.current.setTimeRange('all'));
    expect(result.current.kpis).toEqual({ totalIncome: 0, totalExpense: 0, totalBalance: -200 });
    expect(result.current.timelineData).toEqual([]);
    expect(result.current.categoryData).toEqual([]);
  });
});
