// Pix pago com o cartão de crédito: o banco credita o valor na conta, o Pix sai
// e a compra vem na fatura. As linhas da conta não são receita nem gasto.
import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { Transaction } from '../shared/types/transaction';
import { formatBRL, type Centavos } from '../shared/types/money';
import { todayLocalISO } from '../shared/lib/txDate';
import { budgetFlowDirection, budgetSpentCents, isCardPixBridge } from './transactionUtils';
import { computeMonthlyReport } from './exportCSV';
import { calcPareto } from './reportEngine';
import { computeKPIs } from '../hooks/useFinancialKPIs';
import { computeEssentialMonthlyCents, computeFinancialMetrics } from '../hooks/useFinancialMetrics';
import { useDashboardData, useFinancialData } from '../hooks/useFinancialData';
import { computeTopExpenses } from '../hooks/useInsightsEngine';
import { computeMCInputs } from '../hooks/useForecast';
import { computeBurnRate } from '../lib/burnRate';
import { computeKPIs as insightKPIs } from '../lib/insightsEngine';
import { calculateForecast } from './forecastEngine';
import { calculateTransactionTotalsCents } from '../features/transactions/transactionGroupUtils';
import { buildYearReview } from '../features/reports/retrospective/yearReview';
import { buildQueryContext } from '../features/ai-agent/queryContextBuilder';
import { gerarInformeIR } from '../lib/irEngine';

const tx = (over: Record<string, unknown>) => ({
  id: String(over.description), schemaVersion: 2, date: '2026-10-10', category: 'Diversos', type: 'saida', source: 'ofx', accountId: 'a1', ...over,
}) as unknown as Transaction;

const credit = tx({ description: 'CREDITO LIBERAD PIX 7745', value_cents: 28000, type: 'entrada' });
const out = tx({ description: 'PIX CARTAO WALDIR 03 04', value_cents: 28000 });
const purchase = tx({ description: 'PIX WALDIR WERLEI DE CA', value_cents: 28000, category: 'Outros', source: 'pdf', accountId: undefined, cardId: 'c1' });
const salary = tx({ description: 'SALARIO', value_cents: 100000, type: 'entrada', category: 'Salário', date: '2026-10-05' });
const month = [salary, credit, out, purchase];
const now = new Date(2026, 9, 20, 12);

describe('Pix pago com o cartão', () => {
  it('reconhece o crédito, a saída e a devolução do crédito no extrato da conta', () => {
    expect(isCardPixBridge(credit)).toBe(true);
    expect(isCardPixBridge(out)).toBe(true);
    expect(isCardPixBridge(tx({ description: 'EST CRED LIB PIX 7745', value_cents: 1 }))).toBe(true);
    expect(isCardPixBridge(tx({ description: 'Crédito liberado Pix', value_cents: 1, type: 'entrada' }))).toBe(true);
  });

  it('não pega a compra da fatura, Pix comum, lançamento manual nem o sentido trocado', () => {
    expect(isCardPixBridge(purchase)).toBe(false);
    expect(isCardPixBridge(tx({ ...out, cardId: 'c1' }))).toBe(false);
    expect(isCardPixBridge(tx({ description: 'PIX TRANSF WALDIR 03 04' }))).toBe(false);
    expect(isCardPixBridge(tx({ description: 'PIX CARTAOZINHO' }))).toBe(false);
    expect(isCardPixBridge(tx({ description: 'CREDITO CARTAO', type: 'entrada' }))).toBe(false);
    expect(isCardPixBridge(tx({ ...out, source: 'manual' }))).toBe(false);
    expect(isCardPixBridge(tx({ ...out, source: undefined }))).toBe(false);
    expect(isCardPixBridge(tx({ ...out, type: 'entrada' }))).toBe(false);
    expect(isCardPixBridge(tx({ ...credit, type: 'saida' }))).toBe(false);
  });

  it('o gasto entra só pela fatura', () => {
    expect(month.map(budgetFlowDirection)).toEqual(['income', null, null, 'expense']);
    expect(month.map(budgetSpentCents)).toEqual([0, 0, 0, 28000]);
  });

  it('Hoje', () => {
    const { result } = renderHook(() => useFinancialData(month, 'geral', 10, 2026));
    expect(result.current.moduleBalances.geral).toMatchObject({ receitas: 1000, despesas: 280, saldo: 720 });
    const chart = renderHook(() => useDashboardData(month, false));
    chart.result.current.setTimeRange('all');
    chart.rerender();
    expect(chart.result.current.kpis).toMatchObject({ totalIncome: 1000, totalExpense: 280 });
    expect(chart.result.current.categoryData).toEqual([expect.objectContaining({ name: 'Outros', value: 280 })]);
  });

  it('indicadores e ritmo', () => {
    expect(computeKPIs(month, now)).toMatchObject({ totalIncome: 1000, totalExpense: 280 });
    expect(computeFinancialMetrics(month, [], 10, 2026)).toMatchObject({ receita: 1000, despesa: 280 });
    expect(computeEssentialMonthlyCents([tx({ ...out, category: 'Moradia' })], 10, 2026).toNumber()).toBe(0);
    const ctx = { transactions: month, accounts: [], currentMonth: '2026-10', today: '2026-10-20' } as unknown as Parameters<typeof insightKPIs>[0];
    expect(insightKPIs(ctx)).toMatchObject({ monthlyIncomeCents: 100000, monthlyExpenseCents: 28000 });
    expect(computeBurnRate(month, 10, 2026, { y: 2026, m: 10, d: 20 })).toMatchObject({ gastoAteHojeCents: 28000, receitasMesCents: 100000 });
    expect(computeMCInputs(month, now)).toMatchObject({ burnRate: 9.33, expectedIncome: 33.33 });
    expect(calculateForecast(month, 1000, 1, now)).toEqual(calculateForecast([salary, purchase], 1000, 1, now));
  });

  it('relatórios, Movimentações e chat', () => {
    expect(computeMonthlyReport(month, 2026, 10)).toMatchObject({ incomeCents: 100000, expenseCents: 28000, topCategories: [{ name: 'Outros', cents: 28000 }] });
    expect(calcPareto(month)).toEqual([expect.objectContaining({ category: 'Outros', total: 280 })]);
    expect(computeTopExpenses(month)).toEqual([expect.objectContaining({ category: 'Outros', totalCents: 28000 })]);
    expect(calculateTransactionTotalsCents(month)).toEqual({ totalInCents: 100000, totalOutCents: 28000, investedCents: 0, netCents: 72000 });
    expect(buildYearReview(month, '2026', '2026-11-02')).toMatchObject({ incomeCents: 100000, expenseCents: 28000 });
  });

  it('chat e imposto de renda', () => {
    const today = todayLocalISO();
    const current = month.map(t => ({ ...t, date: today }));
    expect(buildQueryContext('explain_month', current, null)).toContain(`Despesas: ${formatBRL(28000 as Centavos)}`);
    expect(buildQueryContext('explain_month', current, null)).toContain(`Receitas: ${formatBRL(100000 as Centavos)}`);
    expect(gerarInformeIR(month, 2026)).toEqual(gerarInformeIR([salary, purchase], 2026));
  });
});
