import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RecurringTask, Transaction } from '../shared/types/transaction';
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


function subscription(id: string, overrides: Partial<RecurringTask> = {}): RecurringTask {
  return { id, description: 'Assinatura fictícia', value: 30, category: 'Assinaturas',
    dueDay: 10, active: true, ...overrides };
}

function subscriptionInsight(tasks: RecurringTask[]) {
  return computeCopilotInsights([], tasks, null).find(insight => insight.id === 'subscriptions');
}

describe('valores cadastrados de assinaturas', () => {
  it('separa preços mensais e anuais e não conta receitas, transferências ou inativas', () => {
    const insight = subscriptionInsight([
      subscription('mensal', { frequency: 'mensal', type: 'saida', value_cents: toCentavos(29.90) }),
      subscription('anual', { frequency: 'anual', type: 'despesa', value_cents: toCentavos(120.05) }),
      subscription('receita', { type: 'entrada' }),
      subscription('receita-legada', { type: 'receita' }),
      subscription('transferência', { type: 'transferencia' }),
      subscription('inativa', { active: false }),
      subscription('outra', { category: 'constructor' }),
    ]);
    expect(insight).toMatchObject({
      title: '2 Assinaturas Ativas', severity: 'info',
      body: expect.stringMatching(/R\$\s*29,90 por mês e R\$\s*120,05 por ano/),
    });
    expect(insight?.metric).toBeUndefined();
  });

  it('mostra só o total anual quando não há mensais', () => {
    const insight = subscriptionInsight([
      subscription('anual-1', { frequency: 'anual', value: 120.05 }),
      subscription('anual-2', { frequency: 'anual', value: 89.94 }),
    ]);
    expect(insight?.body).toMatch(/R\$\s*209,99 por ano/);
    expect(insight?.body).not.toContain('por mês');
  });

  it('mantém a recorrência legada sem frequência como mensal e usa reais só sem centavos', () => {
    expect(subscriptionInsight([
      subscription('legada', { category: 'assinaturas', value: 25.55 }),
      subscription('centavos', { value: 999, value_cents: toCentavos(29.90) }),
    ])?.body).toMatch(/R\$\s*55,45 por mês/);
    expect(subscriptionInsight([
      subscription('avulsa'), subscription('receita', { type: 'entrada' }),
    ])).toBeUndefined();
  });
});

describe('mês observado pelo Copilot', () => {
  afterEach(() => vi.useRealTimers());

  it('inclui a data civil de hoje, mas receitas e gastos de amanhã não mudam alertas', () => {
    vi.setSystemTime(new Date(2026, 11, 15, 8)); // antes do meio-dia do parse de datas civis
    const used = [
      ...['2026-09-05', '2026-09-06', '2026-10-07', '2026-10-08', '2026-11-09']
        .map(date => gasto(date, 300)),
      gasto('2026-12-15', 1500),
      { ...gasto('2026-12-14', 3000), type: 'entrada' as const },
    ];
    const upcoming = [
      gasto('2026-12-16', 9000),
      { ...gasto('2026-12-16', 10000), id: 'receita-futura', type: 'receita' as const },
    ];
    const baseline = computeCopilotInsights(used, [], 2000);
    expect(baseline).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'burn-rate', metric: '20d restantes' }),
      expect.objectContaining({ id: 'spike-Outros', metric: expect.stringMatching(/^R\$\s1\.000,00 acima da média$/) }),
      expect.objectContaining({ id: 'savings-rate', metric: '50% de sobra' }),
    ]));
    expect(computeCopilotInsights([...used, ...upcoming], [], 2000)).toEqual(baseline);
  });

  it('mantém o último dia do ano observado à noite, sem incluir janeiro nem o mês anterior', () => {
    vi.setSystemTime(new Date(2026, 11, 31, 23, 50));
    const result = computeCopilotInsights([
      gasto('2026-11-30', 8000),
      gasto('2026-12-31', 310),
      gasto('2027-01-01', 3000),
    ], [], 200);
    expect(result).toEqual([expect.objectContaining({
      id: 'burn-rate', metric: '20d restantes',
    })]);
  });
});

describe('gastos e sobra do mês no Copilot', () => {
  afterEach(() => vi.useRealTimers());

  it('pagamento de fatura, transferência, aporte e resgate não mudam gastos ou sobra; rendimento conta', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 12));
    const base: Transaction[] = [
      ...['2026-09-10', '2026-09-11', '2026-10-12', '2026-10-13', '2026-11-14']
        .map(date => gasto(date, 100)),
      { ...gasto('2026-12-08', 200), cardId: 'cartao-ficticio' },
      gasto('2026-12-15', 100),
      { ...gasto('2026-12-01', 1200), type: 'entrada', description: 'Salário fictício' },
      { ...gasto('2026-12-16', 100), type: 'receita', description: 'Rendimento de aplicação' },
    ];
    const movements: Transaction[] = [
      { ...gasto('2026-12-14', 900), paidInvoiceMonth: '2026-12' },
      { ...gasto('2026-12-17', 2000), type: 'transferencia' },
      { ...gasto('2026-12-18', 3000), category: 'Investimento', description: 'Aporte fictício' },
      { ...gasto('2026-12-19', 5000), type: 'entrada', description: 'Resgate de aplicação' },
    ];
    const budgetInsights = (transactions: Transaction[]) =>
      computeCopilotInsights(transactions, [], 1000).filter(({ id }) =>
        id === 'week-delta' || id === 'savings-rate' || id.startsWith('spike-'));
    const baseline = budgetInsights(base);
    expect(budgetInsights([...base, ...movements])).toEqual(baseline);
    expect(baseline).toEqual(expect.arrayContaining([
      expect.objectContaining({ id: 'week-delta', metric: '-50%' }),
      expect.objectContaining({ id: 'spike-Outros' }),
      expect.objectContaining({ id: 'savings-rate', title: 'Sobra do mês', metric: '77% de sobra' }),
    ]));
  });

  it('não usa aportes ou receitas para completar a amostra mínima de gastos por categoria', () => {
    vi.setSystemTime(new Date(2026, 11, 15, 12));
    const insights = computeCopilotInsights([
      gasto('2026-11-02', 100),
      { ...gasto('2026-11-03', 2000), type: 'entrada', description: 'Salário fictício' },
      { ...gasto('2026-11-04', 300), category: 'Investimento' },
      { ...gasto('2026-11-05', 1000), paidInvoiceMonth: '2026-11' },
      { ...gasto('2026-11-06', 1000), type: 'transferencia' },
      gasto('2026-12-10', 300),
    ], [], null);
    expect(insights.some(({ id }) => id.startsWith('spike-'))).toBe(false);
  });
});
