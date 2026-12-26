// Estorno de cartão: a mesma regra em todas as telas. Abate o gasto da categoria
// e nunca aparece como receita.
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { budgetFlowCents, budgetFlowDirection, isCardRefund } from './transactionUtils';
import { computeMonthlyReport } from './exportCSV';
import { calcPareto } from './reportEngine';
import { computeKPIs } from '../hooks/useFinancialKPIs';
import { computeFinancialMetrics } from '../hooks/useFinancialMetrics';
import { useDashboardData, useFinancialData } from '../hooks/useFinancialData';
import { computeTopExpenses, computeTrend, detectAnomalies } from '../hooks/useInsightsEngine';
import { computeMCInputs } from '../hooks/useForecast';
import { computeBurnRate } from '../lib/burnRate';
import { buildSpendingPace } from '../lib/spendingPace';
import { computeForecast, computeKPIs as insightKPIs } from '../lib/insightsEngine';
import { calculateForecast } from './forecastEngine';
import { calculateTransactionTotalsCents } from '../features/transactions/transactionGroupUtils';
import { buildMonthPlan } from '../features/planning/monthPlan/monthPlan';
import { buildYearReview } from '../features/reports/retrospective/yearReview';
import { buildNonMonthly, shiftMonth } from '../features/planning/nonMonthly/nonMonthly';
import { calculateBudgetAlerts } from './dashboardUtils';
import { withCarryOver } from '../lib/budgetCarryOver';
import { buildSimulationHistory } from '../features/simulation/simulationHistory';

const tx = (over: Record<string, unknown>) => ({
  id: String(over.description), schemaVersion: 2, date: '2026-10-10', category: 'Compras', type: 'saida', ...over,
}) as unknown as Transaction;

const refund = tx({ description: 'ESTORNO LOJA', value_cents: 10000, type: 'entrada', cardId: 'c1' });
const month = [
  tx({ description: 'SALARIO', value_cents: 100000, type: 'entrada', category: 'Salário', date: '2026-10-05' }),
  tx({ description: 'LOJA', value_cents: 30000, cardId: 'c1' }),
  refund,
];
const now = new Date(2026, 9, 20, 12);
const ctx = { transactions: month, accounts: [], currentMonth: '2026-10', today: '2026-10-20' } as unknown as Parameters<typeof insightKPIs>[0];

describe('estorno de cartão', () => {
  it('é só a entrada no cartão com descrição explícita e sem fatura paga', () => {
    expect(isCardRefund(refund)).toBe(true);
    expect(isCardRefund(tx({ ...refund, cardId: undefined }))).toBe(false);
    expect(isCardRefund(tx({ ...refund, paidInvoiceMonth: '2026-09' }))).toBe(false);
    expect(isCardRefund(tx({ ...refund, description: 'PAGAMENTO EFETUADO' }))).toBe(false);
    expect(isCardRefund(tx({ ...refund, type: 'saida' }))).toBe(false);
  });

  it('entra no orçamento como despesa negativa', () => {
    expect(budgetFlowDirection(refund)).toBe('expense');
    expect(budgetFlowCents(refund)).toBe(-10000);
    expect(budgetFlowCents(month[1]!)).toBe(30000);
    expect(budgetFlowCents(month[0]!)).toBe(100000);
  });

  it('reembolso recebido na conta continua receita', () => {
    const pix = tx({ description: 'REEMBOLSO AMIGO', value_cents: 5000, type: 'entrada' });
    expect(budgetFlowDirection(pix)).toBe('income');
    expect(budgetFlowCents(pix)).toBe(5000);
  });
});

describe('estorno de cartão nas somas do mês', () => {
  it('Hoje: resumo e gráficos', () => {
    const { result } = renderHook(() => useFinancialData(month, 'geral', 10, 2026));
    expect(result.current.moduleBalances.geral).toMatchObject({ receitas: 1000, despesas: 200 });
    const chart = renderHook(() => { const d = useDashboardData(month, false); return d; });
    chart.result.current.setTimeRange('all');
    chart.rerender();
    expect(chart.result.current.kpis).toMatchObject({ totalIncome: 1000, totalExpense: 200 });
    expect(chart.result.current.categoryData).toEqual([expect.objectContaining({ name: 'Compras', value: 200 })]);
  });

  it('indicadores', () => {
    expect(computeKPIs(month, now)).toMatchObject({ totalIncome: 1000, totalExpense: 200 });
    expect(computeFinancialMetrics(month, [], 10, 2026)).toMatchObject({ receita: 1000, despesa: 200 });
    expect(insightKPIs(ctx)).toMatchObject({ monthlyIncomeCents: 100000, monthlyExpenseCents: 20000 });
    expect(computeForecast(ctx).projectedIncomeCents).toBe(100000);
  });

  it('ritmo de gasto e previsão', () => {
    expect(computeBurnRate(month, 10, 2026, { y: 2026, m: 10, d: 20 }))
      .toMatchObject({ gastoAteHojeCents: 20000, receitasMesCents: 100000 });
    expect(buildSpendingPace(month, 10, 2026, '2026-10-20')?.totalCents).toBe(20000);
    expect(computeMCInputs(month, now)).toMatchObject({ burnRate: 6.67, expectedIncome: 33.33 });
    expect(calculateForecast(month, 1000, 1, now).finalBalance).toBe(1026.67);
  });

  it('relatórios, Movimentações e planejamento', () => {
    expect(computeMonthlyReport(month, 2026, 10)).toMatchObject({
      incomeCents: 100000, expenseCents: 20000, topCategories: [{ name: 'Compras', cents: 20000, pct: 100 }],
    });
    expect(calcPareto(month)).toEqual([expect.objectContaining({ category: 'Compras', total: 200 })]);
    expect(calculateTransactionTotalsCents(month)).toEqual({ totalInCents: 100000, totalOutCents: 20000, investedCents: 0, netCents: 80000 });
    expect(buildYearReview(month, '2026', '2026-11-02')).toMatchObject({ incomeCents: 100000, expenseCents: 20000 });
    expect(buildMonthPlan(month, [], '2026-10').outside).toEqual([expect.objectContaining({ category: 'Compras', spentCents: 20000 })]);
    expect(buildSimulationHistory(month, '2026-11')).toMatchObject({ stats: { receitaTotalCents: 100000, despesaTotalCents: 20000 } });
  });

  it('orçamento: gasto, alerta e sobra do mês seguinte', () => {
    expect(calculateBudgetAlerts([{ id: 'b', category: 'Compras', month: '2026-10', targetAmountCents: 20000 }], month)[0])
      .toMatchObject({ spentCents: 20000, percentUsed: 100 });
    const limit = (m: string) => ({ category: 'Compras', month: m, targetAmountCents: 50000 as Centavos, carryOver: true });
    const [, nov] = withCarryOver([limit('2026-10'), limit('2026-11')], month, { currentMonth: '2026-11', historyComplete: true });
    expect(nov!.carriedCents).toBe(30000);
  });

  it('gastos que não vêm todo mês: estorno não vira pico', () => {
    const steady = Array.from({ length: 12 }, (_, i) =>
      tx({ description: `LOJA ${i}`, value_cents: 10000, cardId: 'c1', date: `${shiftMonth('2025-12', i)}-05` }));
    const big = [tx({ description: 'TV', value_cents: 40000, cardId: 'c1', date: '2026-08-05' }), tx({ description: 'ESTORNO TV', value_cents: 40000, type: 'entrada', cardId: 'c1', date: '2026-08-09' })];
    expect(buildNonMonthly([...steady, ...big], '2026-12-24')?.items ?? []).toEqual([]);
  });

  it('análises por categoria', () => {
    expect(computeTopExpenses(month)[0]).toMatchObject({ category: 'Compras', totalCents: 20000 });
    expect(computeTrend(month, [tx({ description: 'x', value_cents: 40000 })])).toMatchObject({ currentCents: 20000 });
    expect(detectAnomalies(month)).toEqual([]);
  });

  it('lista só com estorno mostra o que voltou, sem saída negativa', () => {
    expect(calculateTransactionTotalsCents([refund])).toEqual({ totalInCents: 10000, totalOutCents: 0, investedCents: 0, netCents: 10000 });
  });

  it('categoria que só teve estorno não aparece como gasto', () => {
    expect(calcPareto([refund])).toEqual([]);
    expect(computeTopExpenses([refund])).toEqual([]);
    expect(computeMonthlyReport([refund], 2026, 10).topCategories).toEqual([]);
    expect(buildMonthPlan([refund], [], '2026-10').outside).toEqual([]);
  });
});
