// Plano do mês: médias, mês típico, sobra e gasto fora do plano. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import { buildMonthPlan, shiftMonth, type PlanBudget } from './monthPlan';

let seq = 0;
function tx(date: string, type: 'entrada' | 'saida' | 'transferencia', cents: number, category: string, extra: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return { id: `t${seq}`, date, type, value_cents: cents as Centavos, category, description: `item ${seq}`, ...extra } as Transaction;
}
const budget = (category: string, month: string, cents: number): PlanBudget => ({ id: `${category}-${month}`, category, month, targetAmountCents: cents });

const history: Transaction[] = [
  tx('2026-09-05', 'entrada', 1_000_000, 'Salário'),
  tx('2026-10-05', 'entrada', 1_400_000, 'Salário'),
  tx('2026-11-05', 'entrada', 1_100_000, 'Salário'),
  tx('2026-09-10', 'saida', 300_000, 'Alimentação'),
  tx('2026-10-10', 'saida', 300_000, 'Alimentação'),
  tx('2026-11-10', 'saida', 300_100, 'Alimentação'),
  tx('2026-10-20', 'saida', 90_000, 'Presentes'),
  tx('2026-11-03', 'saida', 500, 'Tarifas'),
];

describe('shiftMonth', () => {
  it('atravessa a virada do ano', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
  });
});

describe('buildMonthPlan — sem plano', () => {
  const plan = buildMonthPlan(history, [], '2026-12');

  it('usa os 3 meses fechados antes do mês', () => {
    expect(plan.lookback).toEqual(['2026-09', '2026-10', '2026-11']);
  });

  it('renda típica é a mediana (um mês alto não puxa)', () => {
    expect(plan.typicalIncomeCents).toBe(1_100_000);
  });

  it('média conta os meses sem gasto como zero e arredonda o limite para R$ 10 acima', () => {
    const food = plan.suggestions.find(s => s.category === 'Alimentação');
    expect(food).toMatchObject({ avgCents: 300_033, suggestedCents: 301_000, frequency: 'monthly', monthsWithSpend: 3 });
    const gifts = plan.suggestions.find(s => s.category === 'Presentes');
    expect(gifts).toMatchObject({ avgCents: 30_000, suggestedCents: 30_000, frequency: 'sometimes', monthsWithSpend: 1 });
  });

  it('ignora categorias com média abaixo de R$ 10 e ordena do maior para o menor', () => {
    expect(plan.suggestions.map(s => s.category)).toEqual(['Alimentação', 'Presentes']);
  });

  it('não sugere o que já tem limite no mês', () => {
    const withBudget = buildMonthPlan(history, [budget('alimentação', '2026-12', 280_000)], '2026-12');
    expect(withBudget.suggestions.map(s => s.category)).toEqual(['Presentes']);
  });
});

describe('buildMonthPlan — o que não é gasto fica fora', () => {
  it('pagamento de fatura com compras lançadas, aplicação e transferência não entram', () => {
    const plan = buildMonthPlan([
      ...history,
      tx('2026-10-30', 'saida', 600_000, 'Contas da Casa', { paidInvoiceMonth: '2026-09', cardId: 'c1' }),
      tx('2026-10-12', 'saida', 450_000, 'Diversos', { description: 'APLICACAO CDB' }),
      tx('2026-10-15', 'transferencia', 200_000, 'Transferência'),
      tx('2026-10-16', 'saida', 999_000, 'Lazer', { isDeleted: true }),
    ], [], '2026-12');
    expect(plan.suggestions.map(s => s.category)).toEqual(['Alimentação', 'Presentes']);
  });

  it('fatura sem compras lançadas continua contando como gasto', () => {
    const plan = buildMonthPlan([
      tx('2026-10-30', 'saida', 600_000, 'Contas da Casa', { paidInvoiceMonth: '2026-09', cardId: 'c1', invoiceWithoutDetail: true }),
    ], [], '2026-12');
    expect(plan.suggestions[0]).toMatchObject({ category: 'Contas da Casa', avgCents: 200_000 });
  });
});

describe('buildMonthPlan — com plano', () => {
  const december = [
    ...history,
    tx('2026-12-02', 'saida', 250_000, 'Alimentação'),
    tx('2026-12-03', 'saida', 40_000, 'Lazer'),
    tx('2026-12-03', 'saida', 15_000, 'Lazer'),
  ];
  const budgets = [budget('Alimentação', '2026-12', 200_000), budget('Presentes', '2026-12', 30_000), budget('Alimentação', '2026-11', 310_000)];
  const plan = buildMonthPlan(december, budgets, '2026-12');

  it('soma planejado, gasto no plano e quanto ainda cabe sem compensar o que passou', () => {
    expect(plan.plannedCents).toBe(230_000);
    expect(plan.spentInPlanCents).toBe(250_000);
    expect(plan.leftCents).toBe(30_000);
    expect(plan.lines[0]).toMatchObject({ category: 'Alimentação', leftCents: -50_000 });
  });

  it('mostra o gasto sem limite com sugestão para incluir', () => {
    expect(plan.outside).toEqual([{ category: 'Lazer', spentCents: 55_000, suggestedCents: 55_000 }]);
    expect(plan.outsideCents).toBe(55_000);
  });

  it('traz o plano do mês anterior para repetir e a data do último lançamento', () => {
    expect(plan.previousBudgets.map(b => b.month)).toEqual(['2026-11']);
    expect(plan.lastEntryDate).toBe('2026-12-03');
  });
});
