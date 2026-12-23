/**
 * Estados vazios honestos para conta sem dados financeiros (QA em produção:
 * conta com 0 contas e 0 transações exibia números fictícios/alarmantes).
 *
 * Cobre num único arquivo (limite de arquivos do PR):
 *  - GemeloFinanceiro e SimulationCenter: sem transações → estado vazio, sem
 *    números de exemplo (R$ 5.000 / R$ 3.000 / R$ 1.200); com dados → stats/gráfico.
 *  - DashboardContent: sem dados → sem CrisisModeCard, sem % de risco, sem
 *    "Meta Atrasada" e score neutro.
 *
 * Fica fora de `src/components/DashboardContent.test.tsx` porque aquele arquivo
 * não carrega na main (FirebaseError auth/invalid-api-key ao importar o SDK);
 * aqui o módulo Firebase é mockado.
 */
import { useState } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Account, CreditCardWithMetrics, ModuleBalances, RecurringTask, Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import type { Debt } from '../hooks/useDebts';
import type { ReactNode } from 'react';

// ─── Mocks comuns ─────────────────────────────────────────────────────────────

vi.mock('../shared/api/firebase', () => ({
  FIREBASE_ENABLED: false,
  app: {},
  auth: {},
  db: {},
  functions: {},
}));

const mockSetCurrentPage = vi.fn();
const navigationPeriod = { currentMonth: 5, currentYear: 2026 };
vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({ ...navigationPeriod, setCurrentPage: mockSetCurrentPage }),
}));

let mockPrivacyMode = false;
vi.mock('../contexts/PrivacyContext', () => ({
  usePrivacy: () => ({ isPrivacyMode: mockPrivacyMode }),
}));

vi.mock('recharts', async importOriginal => ({
  ...await importOriginal<typeof import('recharts')>(),
  ResponsiveContainer: ({ children }: { children: ReactNode }) => <>{children}</>,
  ComposedChart: ({ data }: { data: Array<{ label: string }> }) => (
    <div data-testid="projection-chart-months">{data.map(point => point.label).join(' | ')}</div>
  ),
}));

vi.mock('react-countup', () => ({
  default: ({ end, prefix = '', suffix = '' }: { end: number; prefix?: string; suffix?: string }) => (
    <span>{prefix}{end}{suffix}</span>
  ),
}));

// Worker Monte Carlo determinístico: responde a cada postMessage com um resultado fixo.
const workerPostMessage = vi.fn();
const workerTerminate = vi.fn();
const FAKE_RESULT = {
  success: true,
  probabilidadeSobrevivencia: 87,
  p10Final: 1_111_100,
  p50Final: 2_222_200,
  p90Final: 3_333_300,
  chartData: [
    { month: 0, p10: 100000, p50: 100000, p90: 100000, coneBase: 100000, coneHeight: 0 },
    { month: 1, p10: 90000, p50: 110000, p90: 130000, coneBase: 90000, coneHeight: 40000 },
  ],
};
let deferWorkerResponses = false;
const pendingWorkerResponses: Array<(result: typeof FAKE_RESULT | { success: false; error: string }) => void> = [];
vi.mock('../features/simulation/workers/monteCarloWorker?worker', () => ({
  default: class FakeMonteCarloWorker {
    onmessage: ((e: MessageEvent) => void) | null = null;
    onerror: ((e: ErrorEvent) => void) | null = null;
    postMessage(data: unknown) {
      workerPostMessage(data);
      if (deferWorkerResponses) {
        pendingWorkerResponses.push(result => this.onmessage?.({ data: result } as MessageEvent));
      } else {
        setTimeout(() => this.onmessage?.({ data: FAKE_RESULT } as MessageEvent), 0);
      }
    }
    terminate() { workerTerminate(); }
  },
}));

// ─── Mocks do Dashboard ──────────────────────────────────────────────────────

vi.mock('../hooks/useFinancialData', () => ({
  useDashboardData: () => ({
    kpis: [],
    timelineData: [],
    categoryData: [],
    timeRange: '30d',
    setTimeRange: vi.fn(),
    loading: false,
  }),
}));

// Mesmo cenário do QA: Monte Carlo do dashboard com 52% de risco de ficar negativo.
vi.mock('../hooks/useForecast', () => ({
  useForecast: () => ({
    survivalRate: 48,
    ruinProbability: 52,
    riskLevel: 'critical',
    insight: '',
    mcLoading: false,
  }),
}));

vi.mock('../hooks/useFinancialMetrics', () => ({
  useFinancialMetrics: () => ({ metrics: null, loadingMetrics: false }),
}));

vi.mock('../hooks/useBudgets', () => ({
  useBudgets: () => ({ budgets: [], insights: [], loading: false }),
  currentMonthStr: vi.fn(() => '2026-05'),
}));

vi.mock('../hooks/useScoreHistory', () => ({ useScoreHistory: () => ({ history: [] }) }));
vi.mock('../hooks/useQuantumCopilot', () => ({ useQuantumCopilot: () => ({ insights: [] }) }));
vi.mock('../hooks/useAgentAction', () => ({
  useAgentAction: () => ({ status: 'idle', error: null, runAction: vi.fn(), reset: vi.fn() }),
}));

// Stub que expõe o % de risco recebido, para provar que ele não aparece sem dados.
vi.mock('../components/ProactiveBriefing', () => ({
  default: ({ monteCarloData }: { monteCarloData?: { ruinProbability: number } }) => (
    <div data-testid="proactive-briefing">Risco de ficar negativo: {monteCarloData?.ruinProbability}%</div>
  ),
}));
vi.mock('../components/ForecastWidget', () => ({ default: () => <div data-testid="forecast-widget" /> }));
vi.mock('../components/SurvivalHeatmap', () => ({ default: () => <div data-testid="survival-heatmap" /> }));
vi.mock('../components/WealthKPIs', () => ({ default: () => <div data-testid="wealth-kpis" /> }));
vi.mock('../components/DashboardCharts', () => ({ default: () => <div data-testid="dashboard-charts" /> }));
vi.mock('../components/BudgetWidget', () => ({ default: () => <div data-testid="budget-widget" /> }));
vi.mock('../components/SparkLine', () => ({ SparkLine: () => <div data-testid="spark-line" /> }));
vi.mock('../components/KPICards', () => ({ default: () => <div data-testid="kpi-cards" /> }));
vi.mock('../components/QuantumInsights', () => ({ default: () => <div data-testid="quantum-insights" /> }));
vi.mock('../components/TimelineWidget', () => ({ default: () => <div data-testid="timeline-widget" /> }));
vi.mock('../components/GoalsPanel', () => ({ default: () => <div data-testid="goals-panel" /> }));
vi.mock('../components/EconomyChallengeWidget', () => ({ default: () => <div data-testid="economy-challenge" /> }));
vi.mock('../components/FinancialHealthScore', () => ({ default: () => <div data-testid="financial-health-score" /> }));
vi.mock('../components/OneTouchActionsCard', () => ({ default: () => <div data-testid="one-touch" /> }));
vi.mock('../components/dashboard/DailyBriefingCard', () => ({ DailyBriefingCard: () => <div data-testid="daily-briefing" /> }));
vi.mock('../components/dashboard/ScoreHeroCard', () => ({ ScoreHeroCard: () => <div data-testid="score-hero-card" /> }));
vi.mock('../components/dashboard/PatrimonioHeroCard', () => ({ PatrimonioHeroCard: () => <div data-testid="patrimonio-hero" /> }));
vi.mock('../components/WeeklyCashflowWidget', () => ({ default: () => <div data-testid="weekly-cashflow" /> }));
vi.mock('../components/AnomalyAlerts', () => ({ default: () => <div data-testid="anomaly-alerts" /> }));

import GemeloFinanceiro from '../features/simulation/GemeloFinanceiro';
import SimulationCenter from '../features/simulation/SimulationCenter';
import DashboardContent, { type DashboardView } from '../components/DashboardContent';

// ─── Fixtures ────────────────────────────────────────────────────────────────

const cents = (value: number): Centavos => value as Centavos;

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-1',
    description: 'Movimentação',
    value_cents: cents(10000),
    schemaVersion: 2,
    type: 'saida',
    category: 'Alimentação',
    date: '2026-05-10',
    ...overrides,
  } as Transaction;
}

const historyTransactions: Transaction[] = [
  tx({ id: 'in-1', type: 'entrada', category: 'Salário', value_cents: cents(400000), date: '2026-04-05' }),
  tx({ id: 'out-1', type: 'saida', value_cents: cents(150000), date: '2026-04-12' }),
  tx({ id: 'in-2', type: 'entrada', category: 'Salário', value_cents: cents(400000), date: '2026-05-05' }),
  tx({ id: 'out-2', type: 'saida', value_cents: cents(180000), date: '2026-05-12' }),
];

const EXAMPLE_VALUES = /R\$\s?5\.000|R\$\s?3\.000|R\$\s?1\.200|R\$\s?13\.749/;

const emptyBalances = { geral: { saldo: 0, receitas: 0, despesas: 0, patrimonio: 0, dividas: 0 } } as unknown as ModuleBalances;

beforeEach(() => {
  vi.clearAllMocks();
  mockPrivacyMode = false;
  deferWorkerResponses = false;
  pendingWorkerResponses.length = 0;
});

// ─── Gêmeo Financeiro ────────────────────────────────────────────────────────

describe('GemeloFinanceiro — estado vazio', () => {
  function renderGemelo(
    transactions: Transaction[],
    recurringTasks: RecurringTask[] = [],
    historyCoverage: 'loading' | 'partial' | 'filtered' | 'unavailable' | 'complete' = 'complete',
    startingBalanceCents: Centavos | null = cents(0),
  ) {
    return render(
      <GemeloFinanceiro
        uid="uid-test"
        historyCoverage={historyCoverage}
        commitmentCoverage="complete"
        recurringTasks={recurringTasks}
        debts={[]}
        creditCards={[]}
        transactions={transactions}
        startingBalanceCents={startingBalanceCents}
      />,
    );
  }

  const annualExpense: RecurringTask = {
    id: 'annual-insurance', description: 'Seguro anual fictício', value: 900, value_cents: cents(90_000),
    category: 'Outros', frequency: 'anual', type: 'saida', active: true,
    dueMonth: 2, dueDay: 31, businessDayRule: 'postergar',
  };

  it('mostra o vencimento anual ajustado sem somar novamente a despesa ao cálculo', async () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      const pastExpense = tx({ id: 'historic-insurance', description: annualExpense.description, type: 'saida',
        value_cents: cents(90_000), date: '2026-02-26' });
      const existingHistory = [...historyTransactions, pastExpense];
      const view = renderGemelo(existingHistory);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      const initialInput = workerPostMessage.mock.calls[0]![0];
      view.rerender(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[annualExpense]} debts={[]} creditCards={[]} transactions={existingHistory} startingBalanceCents={cents(0)} />);

      const calendar = screen.getByRole('region', { name: 'Próximas despesas anuais' });
      expect(calendar).toHaveTextContent('Seguro anual fictício');
      expect(calendar).toHaveTextContent('26/02/2027');
      expect(calendar).toHaveTextContent(/R\$\s?900,00/);
      expect(calendar).toHaveTextContent('não agenda');
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
      expect(workerPostMessage.mock.calls[0]![0]).toEqual(initialInput);
    } finally {
      vi.useRealTimers();
    }
  });

  it('mostra anuais sem simular só com elas e não inventa vencimento para cadastro incompleto', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      renderGemelo([], [annualExpense, { ...annualExpense, id: 'invalid', description: 'Mal cadastrada', dueMonth: 0 },
        { ...annualExpense, id: 'inactive', description: 'Despesa pausada', active: false },
        { ...annualExpense, id: 'income', description: 'Receita anual', type: 'entrada' }]);
      expect(screen.getByRole('status')).toHaveTextContent('Dados insuficientes para simular');
      const calendar = screen.getByRole('region', { name: 'Próximas despesas anuais' });
      expect(calendar).toHaveTextContent('Revise em Recorrências');
      expect(calendar).not.toHaveTextContent(/Mal cadastrada|Despesa pausada|Receita anual/);
      expect(workerPostMessage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('não mostra os detalhes do calendário anual quando a privacidade está ligada', () => {
    mockPrivacyMode = true;
    try {
      renderGemelo(historyTransactions, [annualExpense]);
      expect(screen.queryByRole('region', { name: 'Próximas despesas anuais' })).not.toBeInTheDocument();
      expect(screen.queryByText('Seguro anual fictício')).not.toBeInTheDocument();
    } finally {
      mockPrivacyMode = false;
    }
  });

  it.each([
    ['loading', 'Carregando histórico para simular…'],
    ['partial', 'Simulação pausada. Ainda faltam lançamentos no histórico.'],
    ['filtered', 'Simulação pausada. Remova os filtros em Movimentações.'],
    ['unavailable', 'Simulação indisponível. O histórico não pôde ser carregado.'],
  ] as const)('não usa uma amostra atraente quando o histórico é %s', async (coverage, notice) => {
    renderGemelo(historyTransactions, [], coverage);
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    expect(screen.queryByText('Sua base mensal')).not.toBeInTheDocument();
    expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
    await new Promise(r => setTimeout(r, 400));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('descarta resposta atrasada de uma simulação cancelada e não sobrescreve a nova', async () => {
    deferWorkerResponses = true;
    const view = renderGemelo(historyTransactions);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    view.rerender(<GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="complete"
      recurringTasks={[]} debts={[]} creditCards={[]} transactions={historyTransactions} startingBalanceCents={cents(100000)} />);
    expect(workerTerminate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    act(() => pendingWorkerResponses[1]!({ ...FAKE_RESULT, p50Final: 4_444_400 }));
    expect(await screen.findByText(/R\$\s?44\.444/)).toBeInTheDocument();
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(screen.getByText(/R\$\s?44\.444/)).toBeInTheDocument();
  });

  it('invalida imediatamente a projeção exibida e cancela debounce em mudanças sucessivas', async () => {
    deferWorkerResponses = true;
    const view = renderGemelo(historyTransactions);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
    const state = (balance: number) => <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete"
      historyCoverage="complete" recurringTasks={[]} debts={[]} creditCards={[]}
      transactions={historyTransactions} startingBalanceCents={cents(balance)} />;
    view.rerender(state(100000));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
    view.rerender(state(0));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({ saldoCents: 0 });
    act(() => pendingWorkerResponses[1]!({ ...FAKE_RESULT, p50Final: 5_555_500 }));
    expect(await screen.findByText(/R\$\s?55\.555/)).toBeInTheDocument();
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
  });

  it('não mantém resultado anterior após falha e permite reexecutar', async () => {
    deferWorkerResponses = true;
    renderGemelo(historyTransactions);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular de novo' }));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    act(() => pendingWorkerResponses[1]!({ success: false, error: 'falha sintética' }));
    expect(await screen.findByText('Simulação indisponível. Toque em Calcular de novo para tentar outra vez.')).toBeInTheDocument();
    expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular de novo' }));
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(3));
    act(() => pendingWorkerResponses[2]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
  });

  it('retira a projeção e encerra o worker se um histórico completo voltar a ficar parcial', async () => {
    const view = renderGemelo(historyTransactions);
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(1);

    view.rerender(
      <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="partial" recurringTasks={[]} debts={[]}
        creditCards={[]} transactions={historyTransactions} startingBalanceCents={cents(0)} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(workerTerminate).toHaveBeenCalledTimes(1);
    expect(workerPostMessage).toHaveBeenCalledTimes(1);

    view.rerender(
      <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="complete" recurringTasks={[]} debts={[]}
        creditCards={[]} transactions={historyTransactions} startingBalanceCents={cents(0)} />,
    );
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
  });

  it('não reaproveita projeções quando os compromissos deixam de estar disponíveis', async () => {
    const props = {
      uid: 'uid-test',
      historyCoverage: 'complete' as const,
      recurringTasks: [], debts: [], creditCards: [],
      transactions: historyTransactions,
      startingBalanceCents: cents(0),
    };
    const renderState = (commitmentCoverage: 'loading' | 'unavailable' | 'complete') =>
      <GemeloFinanceiro {...props} commitmentCoverage={commitmentCoverage} />;
    const view = render(renderState('loading'));
    expect(screen.getByRole('status')).toHaveTextContent('Carregando compromissos');
    expect(workerPostMessage).not.toHaveBeenCalled();

    view.rerender(renderState('complete'));
    await screen.findByText(/R\$\s?22\.222/);

    view.rerender(renderState('unavailable'));
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível confirmar os compromissos');
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(workerTerminate).toHaveBeenCalledTimes(1);
    expect(workerPostMessage).toHaveBeenCalledTimes(1);

    view.rerender(renderState('complete'));
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
  });

  it('pausa sem saldo de partida e descarta o resultado anterior até receber saldo zero explícito', async () => {
    const view = renderGemelo(historyTransactions, [], 'complete', cents(-1050));
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ saldoCents: -1050 });

    view.rerender(
      <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="complete" recurringTasks={[]} debts={[]}
        creditCards={[]} transactions={historyTransactions} startingBalanceCents={null} />,
    );

    expect(screen.getByRole('status')).toHaveTextContent('Saldo de partida indisponível');
    expect(screen.queryByText('Sua base mensal')).not.toBeInTheDocument();
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(workerTerminate).toHaveBeenCalledTimes(1);
    expect(workerPostMessage).toHaveBeenCalledTimes(1);

    view.rerender(
      <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="complete" recurringTasks={[]} debts={[]}
        creditCards={[]} transactions={historyTransactions} startingBalanceCents={cents(0)} />,
    );
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
    expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({ saldoCents: 0 });
  });

  const nonBudgetHistory: Transaction[] = [
    tx({ id: 'transfer-only', type: 'transferencia', value_cents: cents(80_000), date: '2026-04-06' }),
    tx({ id: 'paid-invoice', type: 'saida', paidInvoiceMonth: '2026-05', value_cents: cents(30_000), date: '2026-05-08' }),
    tx({ id: 'investment', type: 'saida', category: 'Investimento', value_cents: cents(15_000), date: '2026-05-09' }),
    tx({ id: 'withdrawal', type: 'entrada', description: 'Resgate de investimento', value_cents: cents(25_000), date: '2026-05-09' }),
  ];

  it('usa apenas receita e consumo reais na média histórica do Gêmeo', async () => {
    const operating: Transaction[] = [
      tx({ id: 'salary', type: 'entrada', description: 'Salário', value_cents: cents(100_000), date: '2026-05-05' }),
      tx({ id: 'expense', type: 'saida', description: 'Compra real', value_cents: cents(10_000), date: '2026-05-10' }),
    ];
    renderGemelo([...operating, ...nonBudgetHistory]);

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
      receitaMensalCents: 100_000, despesaFixaCents: 0, mediaVariavelCents: 10_000,
    });
  });

  it('não projeta no Gêmeo com histórico apenas fora do orçamento e sem compromissos', async () => {
    renderGemelo(nonBudgetHistory);
    expect(screen.getByRole('status')).toHaveTextContent('Dados insuficientes para simular');
    await new Promise(r => setTimeout(r, 400));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('sem transações mostra estado vazio, sem valores de exemplo nem simulação', async () => {
    renderGemelo([]);

    expect(screen.getByText('Dados insuficientes para simular')).toBeInTheDocument();
    expect(screen.getByText(/lançamentos de um mês encerrado ou compromissos confirmados/i)).toBeInTheDocument();
    expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
    expect(screen.queryByText('Sua base mensal')).not.toBeInTheDocument();
    expect(screen.queryByText('Chance de não ficar no vermelho')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(EXAMPLE_VALUES);

    // Nenhuma simulação é disparada com números inventados.
    await new Promise(r => setTimeout(r, 450));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('CTA leva para Movimentações', () => {
    renderGemelo([]);
    fireEvent.click(screen.getByRole('button', { name: 'Ir para Movimentações' }));
    expect(mockSetCurrentPage).toHaveBeenCalledWith('history');
  });

  it('ignora lançamentos do mês em curso na média histórica do Gêmeo', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const transactions = [
      tx({ id: 'closed', type: 'entrada', value_cents: cents(100_000), date: '2026-11-05' }),
      tx({ id: 'current', type: 'entrada', value_cents: cents(10_000), date: '2026-12-05' }),
      tx({ id: 'scheduled', type: 'entrada', value_cents: cents(20_000), date: '2026-12-28' }),
    ];
    try {
      renderGemelo(transactions);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 100_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('pausa o Gêmeo quando só há mês em curso e não há compromissos', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      renderGemelo([tx({ type: 'entrada', value_cents: cents(10_000), date: '2026-12-05' })]);
      expect(screen.getByRole('status')).toHaveTextContent(/mês encerrado/i);
      expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('usa o salário recorrente sem misturar gastos do mês em curso', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const salary = {
      id: 'confirmed-salary', description: 'Salário', value: 0, value_cents: cents(500_000),
      category: 'Salário', dueDay: 5, active: true, type: 'entrada', frequency: 'mensal',
    } as RecurringTask;
    try {
      renderGemelo([tx({ type: 'saida', value_cents: cents(20_000), date: '2026-12-05' })], [salary]);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        receitaMensalCents: 500_000, despesaFixaCents: 0, mediaVariavelCents: 0, desvioVariavelCents: 0,
      });
      expect(screen.getByText(/usa apenas os compromissos confirmados/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('sem transações mas com salário recorrente simula a partir dos compromissos reais', async () => {
    const salario = {
      id: 'rec-salario',
      description: 'Salário',
      value: 0,
      value_cents: cents(500000),
      category: 'Salário',
      dueDay: 5,
      active: true,
      type: 'entrada',
      frequency: 'mensal',
    } as RecurringTask;

    renderGemelo([], [salario]);

    expect(screen.queryByText('Dados insuficientes para simular')).not.toBeInTheDocument();
    expect(screen.getByText('Sua base mensal')).toBeInTheDocument();
    expect(screen.getByText('Faixa de saldos possíveis')).toBeInTheDocument();
    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    // Receita vem do recorrente (R$ 5.000 real), não de histórico nem de exemplo.
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 500000, despesaFixaCents: 0 });
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
  });

  it('dados removidos depois de simular voltam ao estado vazio sem nova execução', async () => {
    const view = renderGemelo(historyTransactions);
    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    await screen.findByText(/R\$\s?22\.222/);

    view.rerender(
      <GemeloFinanceiro uid="uid-test" commitmentCoverage="complete" historyCoverage="complete" recurringTasks={[]} debts={[]} creditCards={[]} transactions={[]} startingBalanceCents={cents(0)} />,
    );

    expect(screen.getByText('Dados insuficientes para simular')).toBeInTheDocument();
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await new Promise(r => setTimeout(r, 450));
    expect(workerPostMessage).toHaveBeenCalledTimes(1);
  });

  it('mantém as datas da projeção do Gêmeo ancoradas em hoje ao navegar pelos meses', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const props = {
      uid: 'uid-test', commitmentCoverage: 'complete' as const, historyCoverage: 'complete' as const,
      recurringTasks: [], debts: [], creditCards: [], transactions: historyTransactions, startingBalanceCents: cents(0),
    };

    try {
      const view = render(<GemeloFinanceiro {...props} />);
      const chart = await screen.findByTestId('projection-chart-months');
      expect(chart).toHaveTextContent('Hoje | Jan/27');

      navigationPeriod.currentMonth = 11;
      view.rerender(<GemeloFinanceiro {...props} />);
      expect(chart).toHaveTextContent('Hoje | Jan/27');
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
    } finally {
      navigationPeriod.currentMonth = 5;
      vi.useRealTimers();
    }
  });

  it('com histórico renderiza DNA, estatísticas e gráfico', async () => {
    renderGemelo(historyTransactions);

    expect(screen.queryByText('Dados insuficientes para simular')).not.toBeInTheDocument();
    expect(screen.getByText('Sua base mensal')).toBeInTheDocument();
    expect(screen.getByText('Faixa de saldos possíveis')).toBeInTheDocument();
    expect(screen.getByText('Chance de não ficar no vermelho')).toBeInTheDocument();

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    // P50 vindo do worker (2.222.200 centavos = R$ 22.222).
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
  });
});

// ─── Simulação Monte Carlo ───────────────────────────────────────────────────

describe('SimulationCenter — estado vazio', () => {
  it('descarta resposta atrasada de uma simulação cancelada e não sobrescreve a nova', async () => {
    deferWorkerResponses = true;
    const view = render(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(0)} />);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    view.rerender(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(100000)} />);
    expect(workerTerminate).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    act(() => pendingWorkerResponses[1]!({ ...FAKE_RESULT, p50Final: 4_444_400 }));
    expect(await screen.findByText(/R\$\s?44\.444/)).toBeInTheDocument();
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(screen.getByText(/R\$\s?44\.444/)).toBeInTheDocument();
  });

  it('invalida imediatamente a projeção exibida e cancela debounce em mudanças sucessivas', async () => {
    deferWorkerResponses = true;
    const view = render(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(0)} />);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
    const state = (balance: number) => <SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(balance)} />;
    view.rerender(state(100000));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
    view.rerender(state(0));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({ saldoCents: 0 });
    act(() => pendingWorkerResponses[1]!({ ...FAKE_RESULT, p50Final: 5_555_500 }));
    expect(await screen.findByText(/R\$\s?55\.555/)).toBeInTheDocument();
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
  });

  it('não mantém resultado anterior após falha e permite reexecutar', async () => {
    deferWorkerResponses = true;
    render(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(0)} />);
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(1));
    act(() => pendingWorkerResponses[0]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular de novo' }));
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(2));
    act(() => pendingWorkerResponses[1]!({ success: false, error: 'falha sintética' }));
    expect(await screen.findByText('Simulação indisponível. Toque em Calcular de novo para tentar outra vez.')).toBeInTheDocument();
    expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular de novo' }));
    await waitFor(() => expect(pendingWorkerResponses).toHaveLength(3));
    act(() => pendingWorkerResponses[2]!(FAKE_RESULT));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
  });

  it.each([
    ['loading', 'Carregando histórico'],
    ['partial', 'Ainda faltam lançamentos'],
    ['filtered', 'Remova os filtros'],
    ['unavailable', 'O histórico não pôde ser carregado'],
  ] as const)('não calcula com cobertura %s mesmo quando já há lançamentos', async (historyCoverage, notice) => {
    const props = { transactions: historyTransactions, startingBalanceCents: cents(0), historyCoverage };
    render(<SimulationCenter {...props} />);
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
    await new Promise(r => setTimeout(r, 400));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('descarta o resultado e o worker quando o histórico perde cobertura', async () => {
    const props = { transactions: historyTransactions, startingBalanceCents: cents(0) };
    const view = render(<SimulationCenter {...props} historyCoverage="complete" />);
    await screen.findByText(/R\$\s?22\.222/);
    view.rerender(<SimulationCenter {...props} historyCoverage="partial" />);
    expect(screen.getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(workerTerminate).toHaveBeenCalledTimes(1);

    view.rerender(<SimulationCenter {...props} historyCoverage="complete" />);
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
  });

  it('não substitui saldo de partida indisponível por zero', async () => {
    render(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Saldo de partida indisponível');
    expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
    await new Promise(r => setTimeout(r, 400));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('retira a projeção sem saldo confirmado e aceita zero e negativo explícitos', async () => {
    const props = { historyCoverage: 'complete' as const, transactions: historyTransactions };
    const view = render(<SimulationCenter {...props} startingBalanceCents={cents(-1050)} />);
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ saldoCents: -1050 });

    view.rerender(<SimulationCenter {...props} startingBalanceCents={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Saldo de partida indisponível');
    expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
    expect(workerTerminate).toHaveBeenCalledTimes(1);

    view.rerender(<SimulationCenter {...props} startingBalanceCents={cents(0)} />);
    await screen.findByText(/R\$\s?22\.222/);
    expect(workerPostMessage).toHaveBeenCalledTimes(2);
    expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({ saldoCents: 0 });
  });

  it('sem transações mostra estado vazio, sem valores de exemplo nem P50', async () => {
    render(<SimulationCenter historyCoverage="complete" transactions={[]} startingBalanceCents={cents(0)} />);

    expect(screen.getByText('Dados insuficientes para simular')).toBeInTheDocument();
    expect(screen.queryByText('Base de cálculo')).not.toBeInTheDocument();
    expect(screen.queryByText('Provável P50')).not.toBeInTheDocument();
    expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(EXAMPLE_VALUES);

    await new Promise(r => setTimeout(r, 450));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('ancora o gráfico em hoje e não desloca os rótulos ao trocar o mês do cabeçalho', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const props = { historyCoverage: 'complete' as const, transactions: historyTransactions, startingBalanceCents: cents(0) };

    try {
      const view = render(<SimulationCenter {...props} />);
      const chart = await screen.findByTestId('projection-chart-months');
      expect(chart).toHaveTextContent('Hoje | Jan/27');

      navigationPeriod.currentMonth = 11;
      view.rerender(<SimulationCenter {...props} />);
      expect(chart).toHaveTextContent('Hoje | Jan/27');
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
    } finally {
      navigationPeriod.currentMonth = 5;
      vi.useRealTimers();
    }
  });

  it('com transações renderiza base de cálculo, KPIs e gráfico', async () => {
    render(<SimulationCenter historyCoverage="complete" transactions={historyTransactions} startingBalanceCents={cents(0)} />);

    expect(screen.queryByText('Dados insuficientes para simular')).not.toBeInTheDocument();
    expect(screen.getByText('Base de cálculo')).toBeInTheDocument();
    expect(screen.getByText('Receita Mensal Média')).toBeInTheDocument();
    expect(screen.getByText('Faixa de saldos possíveis')).toBeInTheDocument();
    // Receita média real: (4.000 + 4.000) / 2 = R$ 4.000.
    expect(screen.getByText(/R\$\s?4\.000/)).toBeInTheDocument();

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(/R\$\s?22\.222/)).toBeInTheDocument();
  });
});

describe('SimulationCenter — buckets de mês', () => {
  const movementsOutsideBudget: Transaction[] = [
    tx({ id: 'transfer', type: 'transferencia', value_cents: cents(80_000), date: '2026-04-06' }),
    tx({ id: 'invoice', type: 'saida', paidInvoiceMonth: '2026-05', value_cents: cents(30_000), date: '2026-05-08' }),
    tx({ id: 'investment', type: 'saida', category: 'Investimento', value_cents: cents(15_000), date: '2026-05-09' }),
    tx({ id: 'withdrawal', type: 'entrada', description: 'Resgate de investimento', value_cents: cents(25_000), date: '2026-05-09' }),
  ];

  it('não soma transferências, quitação de fatura, aportes ou resgates nas médias', async () => {
    const operating: Transaction[] = [
      tx({ id: 'salary', type: 'entrada', description: 'Salário', value_cents: cents(100_000), date: '2026-05-05' }),
      tx({ id: 'expense', type: 'saida', description: 'Compra real', value_cents: cents(10_000), date: '2026-05-10' }),
    ];
    render(<SimulationCenter historyCoverage="complete" startingBalanceCents={cents(0)}
      transactions={[...operating, ...movementsOutsideBudget]} />);

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    // Abril só contém transferência, então não dilui a média de maio.
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
      receitaMensalCents: 100_000, despesaFixaCents: 6_500, mediaVariavelCents: 3_500,
    });
  });

  it('não projeta quando só existem movimentações fora do orçamento', async () => {
    render(<SimulationCenter historyCoverage="complete" startingBalanceCents={cents(0)}
      transactions={movementsOutsideBudget} />);
    expect(screen.getByRole('status')).toHaveTextContent('Dados insuficientes para simular');
    await new Promise(r => setTimeout(r, 400));
    expect(workerPostMessage).not.toHaveBeenCalled();
  });

  it('ignora lançamentos com data futura válida nas médias', async () => {
    const future = tx({
      id: 'future', type: 'entrada', category: 'Salário', value_cents: cents(9_000_000), date: '2099-01-05',
    });
    render(<SimulationCenter historyCoverage="complete" transactions={[...historyTransactions, future]} startingBalanceCents={cents(0)} />);

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    // Só abril e maio contam: receita média = (4.000 + 4.000) / 2 = R$ 4.000.
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 400000 });
    expect(screen.getByText(/R\$\s?4\.000/)).toBeInTheDocument();
  });

  it('pausa por data ilegível e volta a projetar após corrigir o lançamento', async () => {
    const expense = tx({ id: 'invalid', type: 'saida', value_cents: cents(70_000), date: 'not-a-date' });
    const view = render(<SimulationCenter historyCoverage="complete" startingBalanceCents={cents(0)}
      transactions={[...historyTransactions, expense]} />);

    expect(screen.getByRole('status')).toHaveTextContent('Há lançamento sem data válida. Confira Movimentações');
    expect(workerPostMessage).not.toHaveBeenCalled();

    view.rerender(<SimulationCenter historyCoverage="complete" startingBalanceCents={cents(0)}
      transactions={[...historyTransactions, { ...expense, date: '2026-05-12' }]} />);

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 400000 });
  });

  it('calcula a média só com meses encerrados, mesmo com lançamentos no mês atual', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const transactions: Transaction[] = [
      tx({ id: 'closed', type: 'entrada', value_cents: cents(100_000), date: '2026-11-05' }),
      tx({ id: 'current', type: 'entrada', value_cents: cents(10_000), date: '2026-12-05' }),
      tx({ id: 'scheduled', type: 'entrada', value_cents: cents(20_000), date: '2026-12-28' }),
    ];
    try {
      render(<SimulationCenter historyCoverage="complete" transactions={transactions} startingBalanceCents={cents(0)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 100_000, desvioVariavelCents: 0 });
      expect(screen.getByText(/lançamentos de meses encerrados/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('explica a ausência de projeção quando só há lançamentos no mês aberto', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    const transactions = [tx({ type: 'entrada', value_cents: cents(10_000), date: '2026-12-05' })];
    try {
      render(<SimulationCenter historyCoverage="complete" transactions={transactions} startingBalanceCents={cents(0)} />);
      expect(screen.getByRole('status')).toHaveTextContent(/mês encerrado/i);
      expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('usa a média real, sem pisos artificiais de receita/despesa', async () => {
    const small: Transaction[] = [
      tx({ id: 's-in', type: 'entrada', category: 'Salário', value_cents: cents(30000), date: '2026-05-05' }),
      tx({ id: 's-out', type: 'saida', value_cents: cents(5000), date: '2026-05-10' }),
    ];

    render(<SimulationCenter historyCoverage="complete" transactions={small} startingBalanceCents={cents(0)} />);

    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    // Antes: receita forçada a R$ 1.000 e despesa a R$ 500.
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
      receitaMensalCents: 30000,
      despesaFixaCents:   Math.round(5000 * 0.65),
    });
  });
});

// ─── Dashboard "Hoje" ────────────────────────────────────────────────────────

describe('DashboardContent — conta sem dados', () => {
  function DashboardPages(props: Parameters<typeof DashboardContent>[0]) {
    const [view, setView] = useState<DashboardView>('resumo');
    return (
      <>
        <button type="button" onClick={() => setView('saude')}>Aba Saúde</button>
        <DashboardContent {...props} view={view} />
      </>
    );
  }
  const openHealth = () => fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));

  function renderDashboard({ accounts = [], transactions = [], loading = false }: { accounts?: Account[]; transactions?: Transaction[]; loading?: boolean }) {
    return render(
      <DashboardPages
        user={{ uid: 'uid-test' }}
        transactions={transactions}
        allTransactions={transactions}
        loading={loading}
        moduleBalances={emptyBalances}
        monthlyGoal={20}
        setMonthlyGoal={vi.fn()}
        onSaveTransaction={vi.fn().mockResolvedValue(undefined)}
        setIsFormOpen={vi.fn()}
        isFormOpen={false}
        transactionToEdit={null}
        setTransactionToEdit={vi.fn()}
        accounts={accounts}
        recurringTasks={[]}
        briefingAllowed
        historyCoverage={loading ? 'loading' : 'complete'}
        categories={[]}
        creditCards={[]}
        totalFaturaCents={cents(0)}
      />,
    );
  }

  it('sem contas e sem transações: sem modo crise, sem % de risco, sem meta atrasada e score neutro', async () => {
    renderDashboard({});

    expect(screen.queryByText('Atenção: limite crítico')).not.toBeInTheDocument();
    expect(screen.queryByText('Saldo comprometido')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Score de saúde financeira: sem dados ainda')).toHaveTextContent('—');

    openHealth();
    expect(screen.queryByTestId('proactive-briefing')).not.toBeInTheDocument();
    expect(screen.queryByText(/52%/)).not.toBeInTheDocument();
    expect(screen.queryByText('Meta Atrasada')).not.toBeInTheDocument();
    expect(screen.queryByText('Poupança Crítica')).not.toBeInTheDocument();
    expect(screen.queryByTestId('score-hero-card')).not.toBeInTheDocument();
    expect(screen.queryByText('CRÍTICO')).not.toBeInTheDocument();

    expect(await screen.findByText('Sem dados ainda')).toBeInTheDocument();
  });

  it('enquanto o primeiro snapshot carrega: nem estado neutro nem alertas', () => {
    renderDashboard({ loading: true });

    expect(screen.queryByText(/Sem dados ainda/)).not.toBeInTheDocument();
    expect(screen.queryByText('Atenção: limite crítico')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Score de saúde financeira: carregando')).toBeInTheDocument();

    openHealth();
    expect(screen.queryByText(/Sem dados ainda/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('proactive-briefing')).not.toBeInTheDocument();
    expect(screen.queryByText('Meta Atrasada')).not.toBeInTheDocument();
  });

  it('com dados (conta existente) mantém os alertas reais', async () => {
    const account = { id: 'acc-1', name: 'Conta', type: 'corrente' } as unknown as Account;
    renderDashboard({ accounts: [account] });

    // Saldo 0 → disponível ≤ 0 → zona danger: o modo crise é legítimo aqui.
    expect(screen.getByText('Atenção: limite crítico')).toBeInTheDocument();
    expect(screen.queryByLabelText('Score de saúde financeira: sem dados ainda')).not.toBeInTheDocument();

    openHealth();
    expect(await screen.findByTestId('proactive-briefing')).toHaveTextContent('52%');
    expect(screen.getByText('Meta Atrasada')).toBeInTheDocument();
    expect(screen.getByTestId('score-hero-card')).toBeInTheDocument();
  });
});


describe('Convergência do histórico dos simuladores', () => {
  function simulator(kind: 'Centro' | 'Gêmeo', transactions: Transaction[], recurringTasks: RecurringTask[] = []) {
    if (kind === 'Centro') {
      return <SimulationCenter historyCoverage="complete" transactions={transactions} startingBalanceCents={cents(0)} />;
    }
    return <GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
      recurringTasks={recurringTasks} debts={[]} creditCards={[]} transactions={transactions} startingBalanceCents={cents(0)} />;
  }

  const salary = tx({ id: 'closed-salary', type: 'entrada', value_cents: cents(100_000), date: '2026-11-05' });
  const invalid = tx({ id: 'invalid-v2', type: 'saida', schemaVersion: 2, value: 999, date: '2026-10-05' });
  delete invalid.value_cents;

  it.each(['Centro', 'Gêmeo'] as const)('%s usa a conversão canônica de um lançamento legado válido', async kind => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      const legacy = tx({ id: 'legacy-salary', type: 'receita', schemaVersion: 1, value: 1000, date: '2026-11-05' });
      delete legacy.value_cents;
      render(simulator(kind, [legacy]));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 100_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['Centro', invalid, 'sem valor monetário válido'],
    ['Gêmeo', invalid, 'sem valor monetário válido'],
    ['Centro', { ...salary, id: 'bad-date', date: '2026-11-31' }, 'sem data válida'],
    ['Gêmeo', { ...salary, id: 'bad-date', date: '2026-11-31' }, 'sem data válida'],
  ] as const)('%s invalida o resultado e encerra o worker com histórico inválido (%j)', async (kind, malformed, message) => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      const view = render(simulator(kind, [salary]));
      await screen.findByText(/R\$\s?22\.222/);
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
      view.rerender(simulator(kind, [salary, malformed]));
      expect(screen.getByRole('status')).toHaveTextContent(message);
      expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
      expect(screen.queryByText(/R\$\s?22\.222/)).not.toBeInTheDocument();
      expect(workerTerminate).toHaveBeenCalledTimes(1);
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
      view.rerender(simulator(kind, [salary]));
      await screen.findByText(/R\$\s?22\.222/);
      expect(workerPostMessage).toHaveBeenCalledTimes(2);
      expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({ receitaMensalCents: 100_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['Centro', 'Gêmeo'] as const)('%s não bloqueia por valor ausente fora da base histórica', async kind => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      const current = { ...invalid, id: 'current', date: '2026-12-05' };
      const transfer = { ...invalid, id: 'transfer', type: 'transferencia' as const };
      render(simulator(kind, [salary, current, transfer]));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 100_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['Centro', 'Gêmeo'] as const)('%s distingue zero explícito de valor ausente', async kind => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      render(simulator(kind, [salary, { ...invalid, value_cents: cents(0) }]));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 50_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('não transforma histórico inválido em simulação apenas de compromissos no Gêmeo', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      const recurring: RecurringTask = {
        id: 'salary', description: 'Salário', value: 0, value_cents: cents(500_000),
        category: 'Salário', dueDay: 5, active: true, type: 'entrada', frequency: 'mensal',
      };
      render(simulator('Gêmeo', [invalid], [recurring]));
      expect(screen.getByRole('status')).toHaveTextContent('sem valor monetário válido');
      expect(screen.queryByText('Faixa de saldos possíveis')).not.toBeInTheDocument();
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
    }
  });

  it('conserva os centavos ao dividir a despesa estimada no Centro', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      render(simulator('Centro', [tx({ id: 'small', value_cents: cents(10), date: '2026-11-05' })]));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        despesaFixaCents: 7, mediaVariavelCents: 3,
      });
    } finally {
      vi.useRealTimers();
    }
  });
});


describe('Gêmeo — transparência das fontes de receita', () => {
  const recurringSalary: RecurringTask = {
    id: 'salary', description: 'Salário', value: 5000, value_cents: cents(500_000),
    category: 'Salário', dueDay: 5, active: true, type: 'entrada', frequency: 'mensal',
  };
  const salary = tx({
    id: 'historical-salary', description: 'Salário', category: 'Salário',
    type: 'entrada', isRecurring: true, value_cents: cents(500_000), date: '2026-11-05',
  });
  const extra = tx({
    id: 'extra', description: 'Serviço avulso', category: 'Outros',
    type: 'entrada', value_cents: cents(100_000), date: '2026-11-12',
  });

  function renderIncome(transactions: Transaction[], recurringTasks: RecurringTask[]) {
    return render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
      recurringTasks={recurringTasks} debts={[]} creditCards={[]} transactions={transactions}
      startingBalanceCents={cents(0)} />);
  }

  it.each([
    ['receita complementar no histórico', [salary, extra], 600_000],
    ['mesmo salário no histórico', [salary], 500_000],
    ['salário antigo maior', [{ ...salary, value_cents: cents(600_000) }], 600_000],
  ] as const)('expõe a política sem somar valores não vinculados: %s', async (_name, transactions, historical) => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      renderIncome([...transactions], [recurringSalary]);
      const format = (value: number) => (value / 100)
        .toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
        .replace(/\s+/g, ' ');
      expect(screen.getByTestId('gemelo-projected-income')).toHaveTextContent(format(500_000));
      expect(screen.getByTestId('gemelo-historical-income')).toHaveTextContent(format(historical));
      expect(screen.getByText(/Receitas complementares podem ficar de fora/i)).toBeInTheDocument();
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 500_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('distingue projeção futura do saldo disponível e leva ao painel Hoje', () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      renderIncome([salary], [recurringSalary]);
      expect(screen.getByText(/projeção futura de cenários, não o valor disponível para gastar hoje/i)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Consultar estimativa em Hoje' }));
      expect(mockSetCurrentPage).toHaveBeenLastCalledWith('dashboard');
    } finally {
      vi.useRealTimers();
    }
  });

  it('identifica a média histórica como estimativa quando não há renda recorrente', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      renderIncome([salary, extra], []);
      expect(screen.getByTestId('gemelo-projected-income')).toHaveTextContent(/6\.000,00/);
      expect(screen.getByTestId('gemelo-historical-income')).toHaveTextContent(/6\.000,00/);
      expect(screen.getByText(/Essa média é uma estimativa/i)).toBeInTheDocument();
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ receitaMensalCents: 600_000 });
    } finally {
      vi.useRealTimers();
    }
  });

  it('distingue ausência de histórico de receita histórica zero', () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      const view = renderIncome([], [recurringSalary]);
      expect(screen.getByTestId('gemelo-projected-income')).toHaveTextContent(/5\.000,00/);
      expect(screen.getByTestId('gemelo-historical-income')).toHaveTextContent('Sem histórico suficiente');
      view.rerender(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[recurringSalary]} debts={[]} creditCards={[]}
        transactions={[tx({ id: 'expense', value_cents: cents(1000), date: '2026-11-10' })]}
        startingBalanceCents={cents(0)} />);
      expect(screen.getByTestId('gemelo-historical-income')).toHaveTextContent(/R\$\s?0,00/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserva a máscara de privacidade nas duas fontes', () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      mockPrivacyMode = true;
      renderIncome([salary, extra], [recurringSalary]);
      expect(screen.getByTestId('gemelo-projected-income')).toHaveTextContent('•••••');
      expect(screen.getByTestId('gemelo-historical-income')).toHaveTextContent('•••••');
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Gêmeo — duração das dívidas projetadas', () => {
  const debt: Debt = {
    id: 'debt-1', uid: 'uid-test', name: 'Empréstimo fictício', creditor: 'Credor fictício',
    totalCents: cents(400_000), remainingCents: cents(200_000), interestRate: 0,
    installments: 4, paidInstallments: 2, dueDayOfMonth: 10, startDate: '2026-10-10',
    category: 'emprestimo', active: true, createdAt: '2026-10-10', updatedAt: '2026-12-09',
  };

  it('envia a prestação e seu prazo sem repetir a dívida nos gastos fixos permanentes', async () => {
    render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
      recurringTasks={[]} debts={[debt]} creditCards={[]} transactions={[]}
      startingBalanceCents={cents(0)} />);
    await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
    expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
      despesaFixaCents: 0, mediaVariavelCents: 0,
      debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }],
    });
    expect(screen.getByText(/apenas pelo número de parcelas restantes/i)).toBeInTheDocument();
  });

  it('exclui dívidas quitadas e inativas e preserva o residual histórico inicial', async () => {
    vi.setSystemTime(new Date(2026, 11, 9, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[
          debt,
          { ...debt, id: 'paid', paidInstallments: 4, remainingCents: cents(0) },
          { ...debt, id: 'inactive', active: false },
        ]} creditCards={[]} transactions={[
          tx({ id: 'expense', type: 'saida', value_cents: cents(150_000), date: '2026-11-05' }),
        ]} startingBalanceCents={cents(0)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        despesaFixaCents: 0, mediaVariavelCents: 50_000,
        debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }],
      });
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('Gêmeo — programação das faturas futuras', () => {
  const card: CreditCardWithMetrics = {
    id: 'card-1', name: 'Cartão fictício', limit: 5000, closingDay: 10, dueDay: 15,
    color: '#000000', active: true,
    metrics: {
      limitVal: 5000, faturaAtual: 0, faturaCents: cents(0), limitCents: cents(500_000),
      disponivelCents: cents(500_000), disponivel: 5000, compromisso: 0, daysUntilDue: 0,
      isOverLimit: false, alertLevel: 'safe', committedFutureCents: cents(0),
      openTotalCents: cents(0), effectiveAvailableCents: cents(500_000),
      futureInvoices: [], invoicePaymentOptions: [],
    },
  };

  const cardWithoutLimit: CreditCardWithMetrics = {
    ...card,
    limit: 0,
    metrics: {
      ...card.metrics,
      limitVal: 0,
      limitCents: cents(0),
      disponivel: 0,
      disponivelCents: cents(0),
      effectiveAvailableCents: cents(0),
    },
  };

  const futureCharges = [
    tx({ id: 'c1', cardId: card.id, date: '2027-01-15', value_cents: cents(100_001) }),
    tx({ id: 'c2', cardId: card.id, date: '2027-03-15', value_cents: cents(200_002) }),
  ];

  it.each([
    [15, 2, 4], // fechamento em fevereiro/abril, vencimento no mesmo mês
    [5, 3, 5],  // vencimento no mês seguinte ao fechamento
    [0, 2, 4],  // vencimento ausente: estimativa pelo mês de fechamento
  ])('respeita competência e lacunas com vencimento %i', async (dueDay, firstMonth, lastMonth) => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[{ ...card, dueDay }]} confirmedCashBasis
        transactions={futureCharges} startingBalanceCents={cents(0)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        despesaFixaCents: 0, mediaVariavelCents: 0,
        cardInvoicePayments: [
          { month: firstMonth, paymentCents: 100_001 },
          { month: lastMonth, paymentCents: 200_002 },
        ],
      });
      expect(screen.getByText(/A projeção distribui os saldos líquidos futuros/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('abate pagamento vinculado, exclui fatura quitada e cancelamentos e agrega cartões', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card, { ...card, id: 'card-2' }]} confirmedCashBasis
        transactions={[
          ...futureCharges,
          tx({ id: 'p1', cardId: card.id, date: '2026-12-20', value_cents: cents(30_000), paidInvoiceMonth: '2027-01' }),
          tx({ id: 'p2', cardId: card.id, date: '2026-12-20', value_cents: cents(200_002), paidInvoiceMonth: '2027-03' }),
          tx({ id: 'deleted', cardId: card.id, date: '2027-02-15', value_cents: cents(50_000), isDeleted: true }),
          tx({ id: 'other-card', cardId: 'card-2', date: '2027-01-15', value_cents: cents(20_002) }),
          tx({ id: 'current', cardId: card.id, date: '2026-12-15', value_cents: cents(40_000) }),
        ]} startingBalanceCents={cents(0)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        despesaFixaCents: 0,
        cardInvoicePayments: [{ month: 1, paymentCents: 40_000 }, { month: 2, paymentCents: 90_003 }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([card, cardWithoutLimit])('inclui faturas atual e fechada a vencer apenas com caixa confirmado e mantém saldo de hoje (limite $limit)', async (fixture) => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[fixture]} confirmedCashBasis
        transactions={[
          tx({ id: 'closed', cardId: card.id, date: '2026-11-20', value_cents: cents(100_000) }),
          tx({ id: 'current', cardId: card.id, date: '2026-12-10', value_cents: cents(200_000) }),
          tx({ id: 'partial', cardId: card.id, date: '2026-12-12', value_cents: cents(40_000), paidInvoiceMonth: '2026-11' }),
          tx({ id: 'future', cardId: card.id, date: '2027-01-20', value_cents: cents(30_000) }),
        ]} startingBalanceCents={cents(500_000)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        saldoCents: 500_000, despesaFixaCents: 0,
        cardInvoicePayments: [{ month: 1, paymentCents: 260_000 }, { month: 2, paymentCents: 30_000 }],
      });
      expect(screen.getByTestId('gemelo-near-term-card-invoices')).toHaveTextContent(/2\.600,00/);
    } finally {
      vi.useRealTimers();
    }
  });

  it('projeção com apenas fatura atual pode iniciar sem histórico encerrado quando caixa é confirmado', async () => {
    vi.setSystemTime(new Date(2026, 11, 5, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]} confirmedCashBasis
        transactions={[tx({ id: 'open', cardId: card.id, date: '2026-12-03', value_cents: cents(12_345) })]}
        startingBalanceCents={cents(100_000)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        saldoCents: 100_000, cardInvoicePayments: [{ month: 1, paymentCents: 12_345 }],
      });
      expect(screen.getByTestId('gemelo-near-term-card-invoices')).toHaveTextContent(/123,45/);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([card, cardWithoutLimit])('pausa o motor quando parcelas futuras podem já estar descontadas do saldo legado (limite $limit)', async (fixture) => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[fixture]}
        transactions={[
          tx({ id: 'closed', cardId: card.id, date: '2026-11-20', value_cents: cents(100_000) }),
          tx({ id: 'current', cardId: card.id, date: '2026-12-10', value_cents: cents(200_000) }),
          ...futureCharges,
        ]} startingBalanceCents={cents(500_000)} />);
      expect(screen.getByRole('status')).toHaveTextContent(/saldo legado pode já descontar parcelas futuras/i);
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).not.toHaveBeenCalled();
      expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([card, cardWithoutLimit])('não projeta fatura quitada ou vencida sem confirmação e avisa sobre o saldo local antigo (limite $limit)', async (fixture) => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[fixture]} confirmedCashBasis
        transactions={[
          tx({ id: 'expired', cardId: card.id, date: '2026-11-20', value_cents: cents(100_000) }),
          tx({ id: 'paid', cardId: card.id, date: '2026-12-12', value_cents: cents(50_000) }),
          tx({ id: 'settlement', cardId: card.id, date: '2026-12-20', value_cents: cents(50_000), paidInvoiceMonth: '2026-12' }),
        ]} startingBalanceCents={cents(100_000)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ cardInvoicePayments: [] });
      expect(screen.getByText(/não confirmam inadimplência/i)).toBeInTheDocument();
      expect(screen.queryByTestId('gemelo-near-term-card-invoices')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserva privacidade do valor das faturas próximas', () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      mockPrivacyMode = true;
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]} confirmedCashBasis
        transactions={[tx({ id: 'current', cardId: card.id, date: '2026-12-10', value_cents: cents(200_000) })]}
        startingBalanceCents={cents(500_000)} />);
      expect(screen.getByTestId('gemelo-near-term-card-invoices')).toHaveTextContent('•••••');
    } finally {
      vi.useRealTimers();
    }
  });

  it('desmonta a projeção anterior quando o caixa deixa de ser confirmado e retoma somente após confirmação', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      const view = (confirmedCashBasis: boolean) => <GemeloFinanceiro uid="uid-test"
        historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]} confirmedCashBasis={confirmedCashBasis}
        transactions={futureCharges} startingBalanceCents={cents(500_000)} />;
      const { rerender } = render(view(true));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      await waitFor(() => expect(screen.getByTestId('projection-chart-months')).toBeInTheDocument());
      rerender(view(false));
      expect(workerTerminate).toHaveBeenCalled();
      expect(screen.getByRole('status')).toHaveTextContent(/evitar dupla contagem/i);
      expect(screen.queryByTestId('projection-chart-months')).not.toBeInTheDocument();
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).toHaveBeenCalledTimes(1);
      rerender(view(true));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(2));
      expect(workerPostMessage.mock.calls[1]![0]).toMatchObject({
        saldoCents: 500_000,
        cardInvoicePayments: [{ month: 2, paymentCents: 100_001 }, { month: 4, paymentCents: 200_002 }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('pausa com pagamento futuro vinculado e, na data, não desconta novamente do caixa', async () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      const view = (balance: number) => <GemeloFinanceiro uid="uid-test"
        historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]} confirmedCashBasis
        transactions={[
          tx({ id: 'closed', cardId: card.id, date: '2026-11-20', value_cents: cents(100_000) }),
          tx({ id: 'in-advance', cardId: card.id, date: '2026-12-13', value_cents: cents(100_000), paidInvoiceMonth: '2026-11' }),
          tx({ id: 'future-unpaid', cardId: card.id, date: '2027-01-20', value_cents: cents(30_000) }),
        ]} startingBalanceCents={cents(balance)} />;
      const { rerender } = render(view(500_000));
      expect(screen.getByRole('status')).toHaveTextContent(/pagamento de fatura com data futura ou inválida/i);
      await new Promise(resolve => setTimeout(resolve, 400));
      expect(workerPostMessage).not.toHaveBeenCalled();

      vi.setSystemTime(new Date(2026, 11, 13, 12));
      rerender(view(400_000));
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        saldoCents: 400_000, cardInvoicePayments: [{ month: 2, paymentCents: 30_000 }],
      });
      expect(screen.queryByText(/pagamento de fatura com data futura ou inválida/i)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('não bloqueia a projeção por pagamentos futuros cancelados, vazios ou de outro cartão', async () => {
    vi.setSystemTime(new Date(2026, 11, 12, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]} confirmedCashBasis
        transactions={[
          tx({ id: 'closed', cardId: card.id, date: '2026-11-20', value_cents: cents(100_000) }),
          tx({ id: 'deleted', cardId: card.id, date: '2026-12-13', value_cents: cents(100_000), paidInvoiceMonth: '2026-11', isDeleted: true }),
          tx({ id: 'zero', cardId: card.id, date: '2026-12-13', value_cents: cents(0), paidInvoiceMonth: '2026-11' }),
          tx({ id: 'other', cardId: 'card-other', date: '2026-12-13', value_cents: cents(100_000), paidInvoiceMonth: '2026-11' }),
        ]} startingBalanceCents={cents(500_000)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({
        saldoCents: 500_000, cardInvoicePayments: [{ month: 1, paymentCents: 100_000 }],
      });
    } finally {
      vi.useRealTimers();
    }
  });

  it('não bloqueia saldo legado sem faturas futuras líquidas', async () => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    try {
      render(<GemeloFinanceiro uid="uid-test" historyCoverage="complete" commitmentCoverage="complete"
        recurringTasks={[]} debts={[]} creditCards={[card]}
        transactions={[
          tx({ id: 'income', type: 'entrada', date: '2026-11-01', value_cents: cents(500_000) }),
          tx({ id: 'current', cardId: card.id, date: '2026-12-12', value_cents: cents(50_000) }),
        ]} startingBalanceCents={cents(450_000)} />);
      await waitFor(() => expect(workerPostMessage).toHaveBeenCalledTimes(1));
      expect(workerPostMessage.mock.calls[0]![0]).toMatchObject({ saldoCents: 450_000, cardInvoicePayments: [] });
      expect(screen.getByText(/o saldo de hoje pode já descontar compras no cartão/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });
});
