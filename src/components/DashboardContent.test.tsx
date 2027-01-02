import { useState } from 'react';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreditCardWithMetrics, Transaction, ModuleBalances } from '../shared/types/transaction';
import type { Challenge } from '../hooks/useChallenges';
import type { Budget } from '../hooks/useBudgets';
import type { FinancialMetrics } from '../hooks/useFinancialMetrics';
import type { Centavos } from '../shared/types/money';
import { useSpendingPower } from '../hooks/useSpendingPower';
import { mapBill } from '../features/bills/bills';
import { purchaseAnswer } from '../features/intelligence/purchase';
import { PrivacyProvider } from '../contexts/PrivacyContext';

const mockUseBudgets = vi.fn();
const mockUseForecast = vi.fn();
const mockScoreHistory = vi.fn().mockReturnValue({ history: [], loading: false });
const mockUseFinancialMetrics = vi.fn().mockReturnValue({ metrics: null, loadingMetrics: false });
let navigationMonth = { currentMonth: 5, currentYear: 2026 };
const setCurrentPageMock = vi.fn();
const setCurrentMonthMock = vi.fn();
const setCurrentYearMock = vi.fn();

const mockChallenges = vi.fn();
const updateChallengeXP = vi.fn();
vi.mock('../hooks/useChallenges', async (importOriginal) => ({
  ...await importOriginal<typeof import('../hooks/useChallenges')>(),
  useChallenges: () => mockChallenges(),
}));

vi.mock('react-countup', () => ({
  default: ({ end, prefix = '' }: { end: number; prefix?: string }) => <span>{prefix}{end}</span>,
}));

vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({ ...navigationMonth, setCurrentPage: setCurrentPageMock, setCurrentMonth: setCurrentMonthMock, setCurrentYear: setCurrentYearMock }),
}));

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

vi.mock('../hooks/useForecast', () => ({
  useForecast: (...args: unknown[]) => {
    mockUseForecast(...args);
    return {
      survivalRate: 100,
      ruinProbability: 0,
      riskLevel: 'low',
      insight: '',
      mcLoading: false,
    };
  },
}));

vi.mock('../hooks/useFinancialMetrics', () => ({
  useFinancialMetrics: () => mockUseFinancialMetrics(),
}));

// Avisos que leem o banco direto têm testes próprios.
vi.mock('../features/bills/useBills', () => ({ useBills: () => ({ bills: [], loading: false, failed: false, refresh: vi.fn() }) }));
vi.mock('../features/bills/BillSuggestions', () => ({ BillSuggestions: () => null }));
vi.mock('../features/home/MonthCloseNotice', () => ({ MonthCloseNotice: () => null }));
vi.mock('../hooks/useScoreHistory', () => ({
  useScoreHistory: (...args: unknown[]) => mockScoreHistory(...args),
}));
// Sem banco nos testes: toda tabela está lida e vazia.
vi.mock('../hooks/supabase/useSupabaseTable', async importOriginal => ({
  ...(await importOriginal<object>()),
  useSupabaseTable: () => ({ items: [], loading: false, error: null, refresh: async () => undefined, readyUid: '' }),
}));
vi.mock('./dashboard/PatrimonioHeroCard', () => ({ PatrimonioHeroCard: () => <div data-testid="patrimonio-hero" /> }));

vi.mock('../hooks/useBudgets', () => ({
  useBudgets: (...args: unknown[]) => mockUseBudgets(...args),
  currentMonthStr: vi.fn(() => '2026-05'),
}));

vi.mock('./ForecastWidget', () => ({ default: () => <div data-testid="forecast-widget" /> }));
vi.mock('./ProactiveBriefing', () => ({
  default: (props: { forecast?: unknown; monteCarloData?: unknown }) => (
    <div data-testid="proactive-briefing" data-projection={Boolean(props.forecast || props.monteCarloData)} />
  ),
}));
vi.mock('./SurvivalHeatmap', () => ({ default: () => <div data-testid="survival-heatmap" /> }));
vi.mock('./WealthKPIs', () => ({ default: () => <div data-testid="wealth-kpis" /> }));
vi.mock('./DashboardCharts', () => ({ default: () => <div data-testid="dashboard-charts" /> }));
vi.mock('./KPICards', () => ({ default: () => <div data-testid="kpi-cards" /> }));

import DashboardContent, { type DashboardView } from './DashboardContent';
import { projectCardInvoices } from '../lib/cardProjection';
import { buildForecastEvents } from '../features/simulation/forecastMonteCarlo';
import { getDashboardCommitmentsCoverage } from './dashboard/dashboardCommitmentsCoverage';

const cents = (value: number): Centavos => value as Centavos;

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id:            'tx-dashboard',
    description:   'Movimentacao',
    value_cents:   cents(0),
    schemaVersion: 2,
    type:          'saida',
    category:      'Outros',
    date:          '2026-05-01',
    ...overrides,
  } as Transaction;
}

function budget(overrides: Partial<Budget>): Budget {
  return {
    id:                'budget-dashboard',
    category:          'Alimentação',
    targetAmount:      100,
    targetAmountCents: cents(10000),
    period:            'monthly',
    month:             '2026-05',
    createdAt:         1,
    ...overrides,
  };
}

function creditCardWithInvoice(amount: number): CreditCardWithMetrics {
  return {
    id: 'agenda-card', name: 'Cartão da agenda', active: true, color: '#fff',
    closingDay: 1, dueDay: 2, limit: 1000,
    metrics: {
      limitVal: 1000, faturaAtual: amount / 100, faturaCents: cents(amount), limitCents: cents(100000),
      disponivelCents: cents(100000 - amount), disponivel: (100000 - amount) / 100,
      compromisso: amount / 1000, daysUntilDue: 5,
      isOverLimit: false, alertLevel: 'safe', committedFutureCents: cents(0), openTotalCents: cents(amount),
      effectiveAvailableCents: cents(100000 - amount), futureInvoices: [], invoicePaymentOptions: [],
    },
  };
}

/** Troca de página como no App: a aba muda só `view`, sem remontar a tela. */
function DashboardPages(props: Parameters<typeof DashboardContent>[0]) {
  const [view, setView] = useState<DashboardView>('resumo');
  return (
    <>
      <button type="button" onClick={() => setView('resumo')}>Aba Resumo</button>
      <button type="button" onClick={() => setView('metas')}>Aba Metas</button>
      <button type="button" onClick={() => setView('saude')}>Aba Saúde</button>
      <button type="button" onClick={() => setView('projecoes')}>Aba Projeções</button>
      <DashboardContent {...props} view={view} />
    </>
  );
}

function dashboardElement(
  transactions: Transaction[] = [],
  briefing: Partial<Pick<Parameters<typeof DashboardContent>[0], 'briefingAllowed' | 'historyCoverage' | 'historyLoadingMore' | 'onLoadMoreHistory' | 'cashForecastBalanceReady' | 'spendingCommitmentsStatus' | 'saldoIsCash' | 'monthlyTotalsStatus' | 'healthDebtStatus' | 'recurringStatus' | 'accounts' | 'recurringTasks' | 'creditCards' | 'creditCardScheduleStatus' | 'totalFaturaCents' | 'billsState' | 'debtSources' | 'sharedSpendingPower' | 'moduleBalances'>> = {},
) {
  const moduleBalances: ModuleBalances = {
    geral: {
      saldo: 1000,
      receitas: 2000,
      despesas: 1000,
      patrimonio: 1000,
      dividas: 0,
    },
  } as ModuleBalances;

  return (
    <DashboardPages
      user={{ uid: 'uid-dashboard' }}
      transactions={transactions}
      allTransactions={transactions}
      loading={false}
      moduleBalances={moduleBalances}
      monthlyGoal={20}
      setMonthlyGoal={vi.fn()}
      onSaveTransaction={vi.fn().mockResolvedValue(undefined)}
      setIsFormOpen={vi.fn()}
      isFormOpen={false}
      transactionToEdit={null}
      setTransactionToEdit={vi.fn()}
      accounts={[]}
      recurringTasks={[]}
      categories={[]}
      creditCards={[]}
      totalFaturaCents={cents(0)}
      historyCoverage="complete"
      {...briefing}
    />
  );
}

function renderDashboard(...args: Parameters<typeof dashboardElement>) {
  return render(dashboardElement(...args), { wrapper: PrivacyProvider });
}

describe('DashboardContent budget alerts', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    navigationMonth = { currentMonth: 5, currentYear: 2026 };
    mockChallenges.mockReturnValue({ challenges: [], loading: false, updateXP: updateChallengeXP, createChallenge: vi.fn(), deleteChallenge: vi.fn() });
    mockUseFinancialMetrics.mockReturnValue({ metrics: null, loadingMetrics: false });
    mockUseBudgets.mockReturnValue({
      budgets: [],
      insights: [],
      loading: false,
      addBudget: vi.fn(),
      removeBudget: vi.fn(),
      updateBudget: vi.fn(),
    });
  });

  it('agenda de Hoje só mostra valor de fatura com cartão e histórico confirmados', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 28, 12));
      const creditCards = [creditCardWithInvoice(12000)];
      const txs = [transaction({ date: '2026-05-25', cardId: 'agenda-card', value_cents: cents(12000) })];
      const { rerender } = renderDashboard(txs, { creditCards, historyCoverage: 'partial' });
      const agenda = () => within(screen.getByRole('region', { name: 'Próximos 7 dias' }));
      expect(agenda().getByText('Dia de fechamento')).toBeInTheDocument();
      expect(agenda().queryByText(/R\$\s?120,00/)).not.toBeInTheDocument();
      rerender(dashboardElement(txs, { creditCards, historyCoverage: 'complete' }));
      expect(agenda().getAllByText(/R\$\s?120,00/)).toHaveLength(2);
      rerender(dashboardElement(txs, { creditCards, historyCoverage: 'complete', creditCardScheduleStatus: 'unavailable' }));
      expect(agenda().queryByText('Cartão da agenda')).not.toBeInTheDocument();
      expect(agenda().getByRole('status')).toHaveTextContent('Não foi possível confirmar os cartões');
    } finally {
      vi.useRealTimers();
    }
  });

  it('agenda de Hoje não usa recorrências carregadas parcialmente', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      const recurringTasks = [{
        id: 'agenda-pending', description: 'Recorrência da agenda parcial', value: 42,
        value_cents: cents(4200), category: 'Outros', dueDay: 11, active: true, type: 'saida' as const,
      }];
      const { rerender } = renderDashboard([], { recurringTasks, recurringStatus: 'unavailable' });
      const agenda = () => within(screen.getByRole('region', { name: 'Próximos 7 dias' }));
      expect(agenda().queryByText('Recorrência da agenda parcial')).not.toBeInTheDocument();
      expect(agenda().getByRole('status')).toHaveTextContent('Não foi possível confirmar as recorrências da agenda');
      rerender(dashboardElement([], { recurringTasks, recurringStatus: 'ready' }));
      expect(agenda().getByText('Recorrência da agenda parcial')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('renderiza estado vazio de alertas sem quebrar', () => {
    renderDashboard();

    expect(screen.getByText('Alertas — Tudo sob controle')).toBeInTheDocument();
    expect(screen.getByText('Sem alertas críticos, faturas próximas ou despesas vencendo.')).toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/NaN|Infinity/);
  });

  it.each([
    [{ recurringStatus: 'loading' as const }, 'Carregando recorrências para os alertas'],
    [{ recurringStatus: 'unavailable' as const }, 'Não foi possível confirmar as recorrências'],
    [{ creditCardScheduleStatus: 'loading' as const }, 'Carregando cartões para os alertas'],
    [{ creditCardScheduleStatus: 'unavailable' as const }, 'Não foi possível confirmar os cartões'],
  ])('não dá sinal verde se uma fonte de alertas não estiver confirmada', (status, notice) => {
    const { rerender } = renderDashboard([], status);
    const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
    expect(alerts.getByRole('status')).toHaveTextContent(notice);
    expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
    rerender(dashboardElement());
    expect(screen.getByText('Alertas — Tudo sob controle')).toBeInTheDocument();
  });

  it('mantém alertas confirmados quando outra fonte de compromissos deixa de responder', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      mockUseBudgets.mockReturnValue({ budgets: [budget({})], insights: [], loading: false });
      const transactions = [transaction({ category: 'Alimentação', value_cents: cents(8500), date: '2026-05-10' })];
      const recurringTasks = [{
        id: 'pending', description: 'Despesa da consulta parcial', value: 42,
        value_cents: cents(4200), category: 'Outros', dueDay: 11, active: true, type: 'saida' as const,
      }];
      const { rerender } = renderDashboard(transactions, { recurringTasks });
      const alerts = () => within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(alerts().getByRole('button', { name: /Despesa da consulta parcial/ })).toBeInTheDocument();
      rerender(dashboardElement(transactions, { recurringTasks, recurringStatus: 'unavailable' }));
      expect(alerts().getByRole('button', { name: 'Orçamento em atenção: Alimentação' })).toBeInTheDocument();
      expect(alerts().queryByRole('button', { name: /Despesa da consulta parcial/ })).not.toBeInTheDocument();
      expect(alerts().getByRole('status')).toHaveTextContent('Não foi possível confirmar as recorrências');
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    { date: new Date(2026, 11, 23, 22), dueMonth: 12, dueDay: 25, rule: 'antecipar', expected: '1d' },
    { date: new Date(2026, 11, 30, 22), dueMonth: 1, dueDay: 1, rule: 'postergar', expected: '5d' },
  ] as const)('alerta de Hoje usa o dia útil cadastrado nas viradas de feriado', ({ date, dueMonth, dueDay, rule, expected }) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(date);
      renderDashboard([], { recurringTasks: [{
        id: 'annual', description: 'Despesa anual', value: 80,
        category: 'Outros', dueDay, dueMonth, active: true, type: 'saida', frequency: 'anual', businessDayRule: rule,
      }] });
      const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(alerts.getByRole('button', { name: `Despesa fixa em ${expected}: Despesa anual` })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('alerta de Hoje não repete a recorrência já registrada na competência', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 22));
      const task = {
        id: 'fixed', description: 'Mensalidade registrada', value: 50,
        category: 'Outros', dueDay: 12, active: true, type: 'saida' as const,
      };
      const { rerender } = renderDashboard([], { recurringTasks: [{ ...task, lastExecutedMonth: '2026-05' }] });
      expect(screen.queryByRole('button', { name: /Mensalidade registrada/ })).not.toBeInTheDocument();
      rerender(dashboardElement([], { recurringTasks: [{ ...task, lastExecutedMonth: '2026-04' }] }));
      expect(screen.getByRole('button', { name: 'Despesa fixa em 2d: Mensalidade registrada' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([[2027, 28], [2028, 29]])('alerta de fechamento no dia 31 usa o último dia de fevereiro de %s', (year, day) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(year, 1, day, 23));
      const creditCards = [{ ...creditCardWithInvoice(12000), closingDay: 31 }];
      renderDashboard([], { creditCards });
      const alert = screen.getByRole('button', { name: 'Fatura fecha hoje: Cartão da agenda' });
      expect(within(alert).getByText(`Fechamento: ${day}/02`)).toBeInTheDocument();
      const agenda = within(screen.getByRole('region', { name: 'Próximos 7 dias' }));
      expect(agenda.getByText('Fechamento')).toBeInTheDocument();
      expect(agenda.getByText('Hoje')).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('alerta de fechamento não dispara para fatura confirmada com saldo zero', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 28, 12));
      const { rerender } = renderDashboard([], { creditCards: [creditCardWithInvoice(0)] });
      expect(screen.queryByRole('button', { name: /Fatura fecha.*Cartão da agenda/ })).not.toBeInTheDocument();
      expect(screen.getByText('Alertas — Tudo sob controle')).toBeInTheDocument();
      rerender(dashboardElement([], { creditCards: [creditCardWithInvoice(12000)] }));
      expect(screen.getByRole('button', { name: /Fatura fecha.*Cartão da agenda/ })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['2026-05-29', '2026-05-32', ''])('fechamento em Hoje não confirma a fatura com pagamento de data %j', (date) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 28, 12));
      const affected = { ...creditCardWithInvoice(0), dueDay: 20 };
      const other = { ...creditCardWithInvoice(16000), id: 'other', name: 'Outro cartão', dueDay: 20 };
      const transactions = [transaction({
        cardId: affected.id, paidInvoiceMonth: '2026-05', value_cents: cents(12000), date,
      })];
      const { rerender } = renderDashboard(transactions, { creditCards: [affected] });
      const alerts = () => within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      const agenda = () => within(screen.getByRole('region', { name: 'Próximos 7 dias' }));
      expect(alerts().queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
      expect(alerts().getByRole('status')).toHaveTextContent('pagamentos agendados ou com data inválida');
      expect(agenda().getByText('Dia de fechamento')).toBeInTheDocument();

      rerender(dashboardElement(transactions, { creditCards: [{ ...creditCardWithInvoice(5500), dueDay: 20 }, other] }));
      expect(alerts().queryByRole('button', { name: /Fatura fecha.*Cartão da agenda/ })).not.toBeInTheDocument();
      expect(alerts().getByRole('button', { name: /Fatura fecha.*Outro cartão/ })).toBeInTheDocument();
      expect(agenda().queryByText(/R\$\s?55,00/)).not.toBeInTheDocument();
      expect(agenda().getByText(/R\$\s?160,00/)).toBeInTheDocument();

      rerender(dashboardElement([{ ...transactions[0]!, date: '2026-05-28' }], { creditCards: [affected, other] }));
      expect(alerts().queryByRole('status')).not.toBeInTheDocument();
      expect(agenda().queryByText('Dia de fechamento')).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['partial', 'filtered'] as const)('alerta de fechamento aguarda histórico completo quando está %s', (historyCoverage) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 28, 12));
      const creditCards = [creditCardWithInvoice(12000)];
      const { rerender } = renderDashboard([], { creditCards, historyCoverage });
      const alerts = () => within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(alerts().queryByRole('button', { name: /Fatura fecha.*Cartão da agenda/ })).not.toBeInTheDocument();
      expect(alerts().getByRole('status')).toHaveTextContent('Alertas de fatura pausados até confirmar o histórico');
      expect(screen.getByText('Dia de fechamento')).toBeInTheDocument();
      rerender(dashboardElement([], { creditCards }));
      expect(alerts().getByRole('button', { name: /Fatura fecha.*Cartão da agenda/ })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('H1/H2/H8: parcela em atraso, margem e simulação à vista usam os mesmos compromissos', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12));
      const bills = [mapBill({ kind: 'divida', ref_id: 'loan', month: '2026-12', description: 'Parcela fictícia',
        amount_cents: 80000, due_date: '2026-12-14', status: 'atrasada' })];
      const billsState = { bills, loading: false, failed: false, refresh: vi.fn(), pay: vi.fn(), undo: vi.fn() };
      const transactions = [transaction({ date: '2026-12-10' })];
      const debtSources = { status: 'ready' as const, tasks: [], debts: [], cards: [], transactions };
      const power = renderHook(() => useSpendingPower({ saldo: 1000, recurringTasks: [], cardInvoiceCents: cents(0),
        currentYYYYMM: '2026-12', billsRead: { status: 'ready', bills, today: '2026-12-15' } })).result.current;
      const { rerender } = renderDashboard(transactions, { billsState, debtSources, saldoIsCash: true, sharedSpendingPower: power });
      const spending = () => within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
      expect(spending().getByText(/^R\$\s200,00$/)).toBeInTheDocument();
      expect(screen.getByText('Conta atrasada:')).toBeInTheDocument();
      expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
      // O comando de compra usa a mesma margem de 200. Nenhuma consulta extra.
      const obligations = vi.fn();
      const context = { today: '2026-12-15', transactions, accounts: [], tasks: [], cards: [], debts: [],
        assetsCents: null, invoices: cents(0), cash: cents(100000) };
      expect(await purchaseAnswer('Posso comprar por R$ 400 à vista?', context, power, obligations)).toMatch(/faltariam R\$\s200,00/);
      expect(obligations).not.toHaveBeenCalled();
      rerender(dashboardElement(transactions, { debtSources, saldoIsCash: true, billsState: { ...billsState,
        bills: [{ ...bills[0]!, status: 'a_conferir' }] } }));
      expect(spending().getByRole('status')).toHaveTextContent('Confira as contas e parcelas');
      expect(spending().queryByText(/^R\$\s200,00$/)).not.toBeInTheDocument();
      expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
      rerender(dashboardElement(transactions, { debtSources, saldoIsCash: true, billsState: { ...billsState, failed: true } }));
      expect(spending().getByRole('status')).toHaveTextContent('Não foi possível conferir as contas');
      expect(screen.queryByText('Conta atrasada:')).not.toBeInTheDocument();
      rerender(dashboardElement(transactions, { debtSources, saldoIsCash: true, spendingCommitmentsStatus: 'unavailable',
        billsState: { ...billsState, failed: true } }));
      expect(spending().getByRole('status')).toHaveTextContent('Não foi possível conferir faturas ou despesas fixas');
      expect(spending().queryByText(/^R\$\s200,00$/)).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('H6: leitura de contas indisponível pausa a previsão em vez de exibir uma série incompleta', async () => {
    const transactions = [transaction({ date: '2026-12-15' })];
    const billsState = { bills: [], failed: true, loading: false, refresh: vi.fn(), pay: vi.fn(), undo: vi.fn() };
    renderDashboard(transactions, { billsState, saldoIsCash: true,
      debtSources: { status: 'ready', tasks: [], debts: [], cards: [], transactions } });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    expect(await screen.findByText(/Projeção pausada: contas e parcelas não confirmadas/)).toBeInTheDocument();
    expect(screen.queryByTestId('forecast-widget')).not.toBeInTheDocument();
  });

  it('H6: histórico incompleto mantém o aviso preciso mesmo com contas indisponíveis', async () => {
    const transactions = [transaction({ date: '2026-12-15' })];
    const billsState = { bills: [], failed: true, loading: false, refresh: vi.fn(), pay: vi.fn(), undo: vi.fn() };
    renderDashboard(transactions, { billsState, saldoIsCash: true, historyCoverage: 'partial',
      debtSources: { status: 'unavailable', tasks: [], debts: [], cards: [], transactions } });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const forecast = screen.getByRole('region', { name: 'Projeção de Fluxo de Caixa' });
    expect(within(forecast).getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
    expect(screen.queryByTestId('forecast-widget')).not.toBeInTheDocument();
  });

  it('H6: avisa a primeira falta temporária mesmo quando a projeção fecha o mês positiva', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12));
      const transactions = [transaction({ date: '2026-12-15' })];
      const recurringTasks = [
        { id: 'r1', description: 'Aluguel', type: 'saida' as const, category: 'Moradia', active: true, frequency: 'mensal' as const, dueDay: 17, value: 700, value_cents: cents(70000) },
        { id: 'income', description: 'Receita', type: 'entrada' as const, category: 'Outros', active: true, frequency: 'mensal' as const, dueDay: 22, value: 1000, value_cents: cents(100000) },
      ];
      const bills = [mapBill({ kind: 'conta', ref_id: 'r1', month: '2026-12', description: 'Aluguel',
        amount_cents: 70000, due_date: '2026-12-17', status: 'a_vencer' })];
      const billsState = { bills, loading: false, failed: false, refresh: vi.fn(), pay: vi.fn(), undo: vi.fn() };
      const debtSources = { status: 'ready' as const, tasks: recurringTasks, debts: [], cards: [], transactions };
      const params = { billsState, debtSources, recurringTasks, saldoIsCash: true,
        moduleBalances: { geral: { saldo: 500, receitas: 1000, despesas: 700, patrimonio: 500, dividas: 0 } } as ModuleBalances };
      const { rerender } = renderDashboard(transactions, params);
      const risk = screen.getByRole('button', { name: /Risco de falta de caixa em 17\/12/ });
      expect(risk).toHaveTextContent('Mesmo com fechamento estimado positivo');
      expect(risk).toHaveTextContent(/Faltam R\$\s*200,00/);
      fireEvent.click(risk);
      expect(setCurrentPageMock).toHaveBeenCalledWith('hoje-projecoes');
      // A série começa amanhã: receita vencida hoje ou antes e ainda não registrada
      // não pode gerar uma data de falta de caixa falsamente precisa.
      for (const dueDay of [15, 14]) {
        const tasks = [recurringTasks[0]!, { ...recurringTasks[1]!, dueDay }];
        rerender(dashboardElement(transactions, { ...params, recurringTasks: tasks,
          debtSources: { ...debtSources, tasks } }));
        expect(screen.queryByRole('button', { name: /Risco de falta de caixa/ })).not.toBeInTheDocument();
        expect(screen.getByText(/receita recorrente vencida sem registro/)).toBeInTheDocument();
      }
      const confirmedTasks = [recurringTasks[0]!, { ...recurringTasks[1]!, dueDay: 15, lastExecutedMonth: '2026-12' }];
      rerender(dashboardElement(transactions, { ...params, recurringTasks: confirmedTasks,
        debtSources: { ...debtSources, tasks: confirmedTasks } }));
      expect(screen.getByRole('button', { name: /Risco de falta de caixa em 17\/12/ })).toBeInTheDocument();
      // Com parcela não contemplada na série, não mostrar uma data falsamente precisa.
      rerender(dashboardElement(transactions, { ...params, billsState: { ...billsState, bills: [
        ...bills, mapBill({ kind: 'divida', ref_id: 'loan', month: '2026-12', description: 'Parcela',
          amount_cents: 8000, due_date: '2026-12-16', status: 'a_vencer' }),
      ] } }));
      expect(screen.queryByRole('button', { name: /Risco de falta de caixa/ })).not.toBeInTheDocument();
      expect(screen.getByText(/Data de risco pausada/)).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('evita calcular insights de todos os meses fora da aba Saúde', () => {
    renderDashboard([transaction({})]);
    expect(mockUseBudgets).toHaveBeenLastCalledWith('uid-dashboard', expect.any(Array), expect.objectContaining({ includeInsights: false }));
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    expect(mockUseBudgets).toHaveBeenLastCalledWith('uid-dashboard', expect.any(Array), expect.objectContaining({ includeInsights: true }));
  });

  it('orçamento indisponível não vira lista vazia confirmada nem esconde vencimento presente', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12));
      mockUseBudgets.mockReturnValue({ budgets: [], insights: [], loading: false, coverage: 'unavailable' });
      const { rerender } = renderDashboard([transaction({ date: '2026-12-15' })]);
      const alerts = () => within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(alerts().getByRole('status')).toHaveTextContent('Não foi possível confirmar os orçamentos');
      expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
      rerender(dashboardElement([transaction({ date: '2026-12-15' })], { recurringTasks: [{
        id: 'r1', active: true, description: 'Aluguel', dueDay: 15, value: 100, category: 'Moradia', type: 'saida', frequency: 'mensal',
      }] }));
      expect(alerts().getByRole('button', { name: /Aluguel/ })).toBeInTheDocument();
      expect(alerts().getByRole('status')).toHaveTextContent('Não foi possível confirmar os orçamentos');
    } finally { vi.useRealTimers(); }
  });

  it('não oferece criar orçamento no Briefing até confirmar a lista existente', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12));
      const entries = [3, 4, 5, 6, 7].map(day => transaction({ id: `history-${day}`,
        category: 'Alimentação', date: `2026-11-0${day}`, value_cents: cents(1000) }));
      entries.push(transaction({ id: 'anomaly', category: 'Alimentação', date: '2026-12-10', value_cents: cents(100000) }));
      mockUseBudgets.mockReturnValue({ budgets: [], insights: [], loading: false, coverage: 'unavailable' });
      const { rerender } = renderDashboard(entries);
      fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
      expect(await screen.findByText(/Alimentação:.*acima da média/)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Criar orçamento' })).not.toBeInTheDocument();
      expect(screen.getByText('Não foi possível confirmar os orçamentos.')).toBeInTheDocument();
      mockUseBudgets.mockReturnValue({ budgets: [], insights: [], loading: false, coverage: 'ready' });
      rerender(dashboardElement(entries));
      expect(screen.getByRole('button', { name: 'Criar orçamento' })).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('H3: alertas usam só o mês civil e vencimento de hoje vem antes de orçamento', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 15, 12));
      const months = ['2026-09', '2026-10', '2026-11', '2026-12'];
      mockUseBudgets.mockReturnValue({
        budgets: months.map(month => budget({ id: month, month })),
        insights: [], loading: false,
      });
      const txs = months.map(month => transaction({ id: month, date: month + '-10', category: 'Alimentação', value_cents: cents(12000) }));
      renderDashboard(txs, { recurringTasks: [{
        id: 'aluguel', description: 'Aluguel', category: 'Moradia', value: 500, value_cents: cents(50000),
        dueDay: 15, active: true, type: 'saida', frequency: 'mensal',
      }] });
      const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      const actions = alerts.getAllByRole('button');
      expect(actions).toHaveLength(2);
      expect(actions[0]).toHaveAccessibleName('Despesa fixa em hoje: Aluguel');
      expect(actions[1]).toHaveAccessibleName('Orçamento estourado: Alimentação');
      expect(actions[1]).toHaveTextContent('2026-12');
    } finally { vi.useRealTimers(); }
  });

  it('H4: falta de caixa causada por fatura não é atribuída a gastos fixos', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      renderDashboard([transaction({})], { saldoIsCash: true, totalFaturaCents: cents(120000) });
      expect(screen.getByText(/Compromissos considerados superam o saldo em/)).toBeInTheDocument();
      expect(screen.queryByText(/Gastos fixos superam/)).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('H7: saldo exatamente suficiente informa margem zero, não falta de caixa', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      renderDashboard([transaction({})], { recurringTasks: [{
        id: 'fixed', description: 'Aluguel', category: 'Moradia', value: 1000, value_cents: cents(100000),
        dueDay: 25, active: true, type: 'saida', frequency: 'mensal',
      }] });
      const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(alerts.getByRole('status')).toHaveTextContent('Os compromissos considerados consomem todo o saldo');
      expect(screen.getByText(/Sem margem para novos gastos/)).toBeInTheDocument();
      expect(screen.queryByText(/não cobre os compromissos/)).not.toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it('renderiza budget em atencao no Dashboard', () => {
    mockUseBudgets.mockReturnValue({
      budgets: [budget({})],
      insights: [],
      loading: false,
      addBudget: vi.fn(),
      removeBudget: vi.fn(),
      updateBudget: vi.fn(),
    });

    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      renderDashboard([
        transaction({ category: 'Alimentação', value_cents: cents(8500), date: '2026-05-10' }),
      ]);
      expect(screen.getByRole('button', { name: 'Orçamento em atenção: Alimentação' })).toBeInTheDocument();
      expect(screen.getByText('Alertas')).toBeInTheDocument();
      expect(screen.getByText(/85%/)).toBeInTheDocument();
    } finally { vi.useRealTimers(); }
  });

  it.each([
    ['loading', /Carregando lançamentos para conferir os orçamentos/],
    ['partial', /Orçamentos pausados.*Ainda faltam lançamentos/],
    ['filtered', /Orçamentos pausados.*Remova os filtros/],
    ['unavailable', /Orçamentos indisponíveis/],
  ] as const)('não avalia orçamento quando o histórico está %s', async (historyCoverage, notice) => {
    mockUseBudgets.mockReturnValue({ budgets: [budget({})], insights: [], loading: false });
    renderDashboard([transaction({ category: 'Alimentação', value_cents: cents(8500), date: '2026-05-10' })], {
      historyCoverage,
    });
    const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
    expect(alerts.getByRole('status')).toHaveTextContent(notice);
    expect(alerts.queryByRole('button', { name: 'Orçamento em atenção: Alimentação' })).not.toBeInTheDocument();
    expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const budgets = within(await screen.findByRole('region', { name: 'Orçamentos do mês' }));
    expect(budgets.getByRole('status')).toHaveTextContent(notice);
    expect(budgets.queryByRole('button')).not.toBeInTheDocument();
  });

  it.each([
    ['loading', null],
    ['partial', 'Carregue os lançamentos restantes'],
    ['filtered', 'Remova os filtros'],
    ['unavailable', 'O histórico está indisponível'],
    ['complete', null],
  ] as const)('protege o briefing quando a cobertura é %s', async (coverage, notice) => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { briefingAllowed: true, historyCoverage: coverage });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    if (coverage === 'complete') {
      expect(await screen.findByTestId('proactive-briefing')).toBeInTheDocument();
    } else {
      expect(screen.queryByTestId('proactive-briefing')).not.toBeInTheDocument();
    }
    if (notice) expect(await within(screen.getByRole('region', { name: 'Saúde Financeira' })).findByText(new RegExp(`^Briefing IA pausado.*${notice}`))).toBeInTheDocument();
    else expect(screen.queryByText(/Briefing IA pausado/)).not.toBeInTheDocument();
  });

  it.each(['loading', 'unavailable'] as const)(
    'mantém o Briefing IA do histórico sem projetar com compromissos %s no caixa',
    async spendingCommitmentsStatus => {
      renderDashboard([transaction({ value_cents: cents(8500) })], {
        briefingAllowed: true, saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus,
      });
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' })); });
      expect(await screen.findByTestId('proactive-briefing', undefined, { timeout: 3500 })).toHaveAttribute('data-projection', 'false');
      expect(screen.getByText(/Projeção do Briefing IA pausada/)).toBeInTheDocument();
      expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), undefined, false, expect.any(Function));
    },
  );

  it('descarta o resumo anterior se a confirmação dos compromissos for perdida e retoma quando voltar', async () => {
    const txs = [transaction({ value_cents: cents(8500) })];
    const confirmed = { briefingAllowed: true, saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready' } as const;
    const { rerender } = renderDashboard(txs, confirmed);
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' })); });
    const oldBriefing = await screen.findByTestId('proactive-briefing', undefined, { timeout: 3500 });
    expect(oldBriefing).toHaveAttribute('data-projection', 'true');

    rerender(dashboardElement(txs, { ...confirmed, spendingCommitmentsStatus: 'unavailable' }));
    expect(screen.getByTestId('proactive-briefing')).toHaveAttribute('data-projection', 'false');
    expect(oldBriefing).not.toBeInTheDocument();

    rerender(dashboardElement(txs, confirmed));
    expect(screen.getByTestId('proactive-briefing')).toHaveAttribute('data-projection', 'true');
    expect(screen.queryByText(/Projeção do Briefing IA pausada/)).not.toBeInTheDocument();
    expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), expect.anything(), true, expect.any(Function));
  });

  it.each([
    ['2026-12-14', 15000, [{ day: 14, amount: -70 }]],
    ['2026-12-14', 22000, []],
    ['2026-12-40', 15000, [{ day: 14, amount: -70 }]],
    [undefined, 15000, [{ day: 14, amount: -70 }]],
  ] as const)('pausa o Briefing IA com pagamento sem data confirmada (%s, %s)', async (paymentDate, amount, unsafeEvents) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const today = new Date(2026, 11, 13, 12);
      vi.setSystemTime(today);
      const card = { ...creditCardWithInvoice(22000), closingDay: 20, dueDay: 27 };
      const charge = transaction({ id: 'charge', cardId: card.id, date: '2026-12-10', value_cents: cents(22000) });
      const makePayment = (date: Transaction['date']) => transaction({
        id: 'payment', cardId: card.id, date, paidInvoiceMonth: '2026-11', value_cents: cents(amount),
      });
      const renderProps = (payment: Transaction) => {
        const transactions = [charge, payment];
        const projection = projectCardInvoices({
          cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: cents(100000),
          referenceDateISO: '2026-12-13', transactions,
        });
        return { transactions, props: {
          briefingAllowed: true, saldoIsCash: true, cashForecastBalanceReady: true,
          spendingCommitmentsStatus: 'ready' as const,
          creditCards: [{ ...card, metrics: { ...card.metrics, invoicePaymentOptions: projection.invoicePaymentOptions } }],
        } };
      };
      const confirmed = renderProps(makePayment('2026-12-13'));
      const unconfirmed = renderProps(makePayment(paymentDate as Transaction['date']));
      expect(buildForecastEvents([], unconfirmed.props.creditCards, today)).toEqual(unsafeEvents);
      const { rerender } = renderDashboard(confirmed.transactions, confirmed.props);
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' })); });
      const previous = await screen.findByTestId('proactive-briefing', undefined, { timeout: 3500 });
      expect(previous).toHaveAttribute('data-projection', 'true');

      rerender(dashboardElement(unconfirmed.transactions, unconfirmed.props));
      expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), undefined, false, expect.any(Function));
      expect(screen.getByTestId('proactive-briefing')).toHaveAttribute('data-projection', 'false');
      expect(previous).not.toBeInTheDocument();
      expect(screen.getByText(/Confira a data de pagamento da fatura/)).toBeInTheDocument();

      rerender(dashboardElement(confirmed.transactions, confirmed.props));
      expect(screen.getByTestId('proactive-briefing')).toHaveAttribute('data-projection', 'true');
      expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), unsafeEvents, true, expect.any(Function));
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ['outra fatura', '2026-10', 27, [{ day: 14, amount: -220 }]],
    ['fora dos 30 dias', '2026-11', 12, []],
  ] as const)('mantém o Briefing IA quando o pagamento futuro é de %s', (_label, paidInvoiceMonth, dueDay, events) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 13, 12));
      const card = { ...creditCardWithInvoice(22000), closingDay: 20, dueDay };
      const txs = [
        transaction({ id: 'charge', cardId: card.id, date: '2026-12-10', value_cents: cents(22000) }),
        transaction({ id: 'payment', cardId: card.id, date: '2026-12-14', paidInvoiceMonth, value_cents: cents(15000) }),
      ];
      const projection = projectCardInvoices({
        cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: cents(100000),
        referenceDateISO: '2026-12-13', transactions: txs,
      });
      renderDashboard(txs, {
        briefingAllowed: true, saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
        creditCards: [{ ...card, metrics: { ...card.metrics, invoicePaymentOptions: projection.invoicePaymentOptions } }],
      });
      expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), events, true, expect.any(Function));
    } finally {
      vi.useRealTimers();
    }
  });

  it('preserva a projeção histórica no legado, que não calcula eventos de compromissos', async () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      briefingAllowed: true, saldoIsCash: false, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'unavailable',
    });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' })); });
    expect(await screen.findByTestId('proactive-briefing', undefined, { timeout: 3500 })).toHaveAttribute('data-projection', 'true');
    expect(screen.queryByText(/Projeção do Briefing IA pausada/)).not.toBeInTheDocument();
    expect(mockUseForecast).toHaveBeenLastCalledWith(expect.any(Array), expect.any(Number), expect.any(Array), undefined, true, expect.any(Function));
  });

  it.each([
    [{ historyCoverage: 'partial' }, /Ainda faltam lançamentos/],
    [{ historyCoverage: 'filtered' }, /Remova os filtros/],
    [{ historyCoverage: 'unavailable' }, /O histórico não pôde ser carregado/],
    [{ cashForecastBalanceReady: false }, /Não foi possível confirmar o saldo atual/],
    [{ spendingCommitmentsStatus: 'loading' }, /Carregando faturas e despesas fixas/],
    [{ spendingCommitmentsStatus: 'unavailable' }, /Não foi possível conferir faturas ou despesas fixas/],
  ] as const)('suspende o valor para gastar quando faltam fontes: %o', (availability, notice) => {
    renderDashboard([transaction({ value_cents: cents(8500) })], availability);
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    expect(spending.getByRole('status')).toHaveTextContent(notice);
    expect(spending.queryByText(/R\$/)).not.toBeInTheDocument();
    expect(spending.queryByRole('button')).not.toBeInTheDocument();
    expect(spending.queryByText('Como calculamos')).not.toBeInTheDocument();
    expect(spending.queryByText('Zona segura')).not.toBeInTheDocument();
  });

  it('mantém o valor estimado quando todas as leituras usadas estão prontas', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
    });
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    expect(spending.getByText('Estimativa disponível')).toBeInTheDocument();
    expect(spending.queryByRole('status')).not.toBeInTheDocument();
    fireEvent.click(spending.getByRole('button', { name: /Saldo.*conferir em Contas/ }));
    expect(setCurrentPageMock).toHaveBeenLastCalledWith('accounts');
    expect(spending.getByText(/não é a previsão de fechamento do mês/)).toBeInTheDocument();
    fireEvent.click(spending.getByRole('button', { name: 'Consultar projeções no Gêmeo Financeiro' }));
    expect(setCurrentPageMock).toHaveBeenLastCalledWith('gemelo');
  });

  it('atualiza os dias restantes na virada de competência sem remontar o painel', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 10, 29, 12));
      const txs = [transaction({ value_cents: cents(8500) })];
      const view = renderDashboard(txs, { historyCoverage: 'complete' });
      const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
      expect(spending.getByText(/por 1 dia restante/)).toBeInTheDocument();
      vi.setSystemTime(new Date(2026, 11, 1, 12));
      view.rerender(dashboardElement(txs, { historyCoverage: 'complete' }));
      expect(spending.getByText(/por 30 dias restantes/)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('leva à fatura incluída no cálculo somente quando o saldo é de caixa', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
      totalFaturaCents: cents(12000),
    });
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    fireEvent.click(spending.getByRole('button', { name: /Fatura.*conferir em Cartões/ }));
    expect(setCurrentPageMock).toHaveBeenLastCalledWith('cards');
  });

  it('expõe os fixos que formam a estimativa e o atalho da origem', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
      recurringTasks: [{ id: 'origem', description: 'Aluguel fictício da base', type: 'saida', active: true,
        value: 125, value_cents: cents(12500), category: 'Moradia', dueDay: 1, frequency: 'mensal' }],
    });
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    const details = spending.getByText('Como calculamos').closest('details')!;
    const items = within(details).getAllByRole('listitem', { hidden: true });
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveTextContent('Aluguel fictício da base');
    expect(items[0]).toHaveTextContent('125,00');
    fireEvent.click(spending.getByRole('button', { name: /Fixos.*Contas a pagar/ }));
    expect(setCurrentPageMock).toHaveBeenLastCalledWith('contas-a-pagar');
  });

  it('não mostra o saldo de abertura ou um diagnóstico quando falta o saldo confirmado', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      saldoIsCash: true, cashForecastBalanceReady: false,
    });
    const summary = within(screen.getByRole('region', { name: 'Resumo financeiro' }));
    expect(summary.getByRole('heading', { level: 1 })).toHaveTextContent('—');
    expect(summary.getByText('Saldo atual não confirmado.')).toBeInTheDocument();
    expect(summary.queryByText('Situação:')).not.toBeInTheDocument();
    expect(summary.getByRole('button', { name: 'Nova transação' })).toBeEnabled();
  });

  it('preserva saldo confirmado e esconde diagnóstico e tendência sob histórico parcial', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      historyCoverage: 'partial', saldoIsCash: true, cashForecastBalanceReady: true,
    });
    const summary = within(screen.getByRole('region', { name: 'Resumo financeiro' }));
    expect(summary.getByRole('heading', { level: 1 })).toHaveTextContent(/R\$\s?1\.000,00/);
    expect(summary.queryByText('Situação:')).not.toBeInTheDocument();
  });

  it('pausa o Briefing de Hoje até completar o histórico', async () => {
    const month = new Date().toLocaleDateString('sv-SE').slice(0, 7);
    const entries = [transaction({ type: 'entrada', value_cents: cents(100000), date: `${month}-01` })];
    const first = renderDashboard(entries, { historyCoverage: 'partial' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
    expect(await screen.findByText(/Briefing de Hoje pausado.*Ainda faltam lançamentos/)).toBeInTheDocument();
    expect(screen.queryByText('Taxa de poupança do mês')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Criar orçamento' })).not.toBeInTheDocument();
    first.unmount();

    renderDashboard(entries, { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
    expect(await screen.findByText('Briefing de Hoje')).toBeInTheDocument();
    expect(screen.getByText('Taxa de poupança do mês')).toBeInTheDocument();
  });

  it('não projeta no Briefing de Hoje quando recorrências ainda não foram confirmadas', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 0, 10, 12));
      const entries = [transaction({ type: 'entrada', value_cents: cents(100000), date: '2026-01-01' })];
      const { rerender } = renderDashboard(entries, { recurringStatus: 'unavailable', historyCoverage: 'complete' });
      fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
      expect(await screen.findByText('Taxa de poupança do mês')).toBeInTheDocument();
      expect(screen.queryByText(/Resultado previsto do mês/)).not.toBeInTheDocument();
      expect(screen.getByText(/Receitas recorrentes não confirmadas/)).toBeInTheDocument();

      rerender(dashboardElement(entries, { recurringStatus: 'ready', historyCoverage: 'complete' }));
      expect(screen.getByText(/Resultado previsto do mês/)).toBeInTheDocument();
      expect(screen.queryByText(/Receitas recorrentes não confirmadas/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    [new Date(2026, 11, 31, 12), 1],
    [new Date(2027, 0, 1, 12), 2],
  ] as const)('preserva vencimentos cadastrados mas não mostra gráfico ou estimativa de histórico parcial (%s)', (now, occurrences) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(now);
      renderDashboard([], {
        historyCoverage: 'partial',
        recurringTasks: [{ id: 'internet', description: 'Internet sintética', type: 'saida', active: true,
          dueDay: 1, value: 89, category: 'Outros', value_cents: cents(8900) }],
      });
      fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
      const weekly = within(screen.getByRole('region', { name: 'Fluxo de Caixa Semanal' }));
      expect(weekly.getByRole('status')).toHaveTextContent('Ainda faltam lançamentos');
      expect(weekly.queryByLabelText('Fluxo de caixa semanal')).not.toBeInTheDocument();
      expect(weekly.queryByText('Resultado estimado em 2 semanas')).not.toBeInTheDocument();
      expect(weekly.getAllByText('Internet sintética')).toHaveLength(occurrences);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each(['loading', 'unavailable'] as const)('não projeta sem recorrentes, mas preserva o histórico (%s)', (recurringStatus) => {
    renderDashboard([], { historyCoverage: 'complete', recurringStatus });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const weekly = within(screen.getByRole('region', { name: 'Fluxo de Caixa Semanal' }));
    expect(weekly.getByRole('status')).toHaveTextContent('recorrências');
    expect(weekly.getByLabelText('Fluxo de caixa semanal')).toBeInTheDocument();
    expect(weekly.queryByText('Resultado estimado em 2 semanas')).not.toBeInTheDocument();
  });

  it('identifica a estimativa quando as duas fontes estão disponíveis', () => {
    renderDashboard([], { historyCoverage: 'complete', recurringStatus: 'ready' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const weekly = within(screen.getByRole('region', { name: 'Fluxo de Caixa Semanal' }));
    expect(weekly.getByText('Resultado estimado em 2 semanas')).toBeInTheDocument();
  });

  describe('fontes do Quantum Copilot', () => {
    const subscriptions = [
      { id: 'a', description: 'Vídeo fictício', type: 'saida', category: 'Assinaturas', value: 30, value_cents: cents(3000), active: true, dueDay: 1 },
      { id: 'b', description: 'Música fictícia', type: 'saida', category: 'Assinaturas', value: 20, value_cents: cents(2000), active: true, dueDay: 2 },
    ] as const;

    function openCopilot(options: Parameters<typeof renderDashboard>[1]) {
      const date = new Date().toISOString().slice(0, 10);
      renderDashboard([transaction({ date, value_cents: cents(300000) })], { recurringTasks: [...subscriptions], ...options });
      fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
      return within(screen.getByRole('region', { name: 'Quantum Copilot' }));
    }

    it('não usa extrato parcial, mas mantém assinaturas confirmadas', () => {
      const copilot = openCopilot({ historyCoverage: 'partial' });
      expect(copilot.getByRole('status')).toHaveTextContent('Histórico incompleto');
      expect(copilot.getByText('2 Assinaturas Ativas')).toBeInTheDocument();
      expect(copilot.getByText(/Valores cadastrados: R\$\s*50,00 por mês/)).toBeInTheDocument();
      expect(copilot.queryByText('Ritmo de uso do caixa')).not.toBeInTheDocument();
    });

    it('não usa saldo não confirmado nem recorrências indisponíveis', () => {
      const copilot = openCopilot({ historyCoverage: 'complete', cashForecastBalanceReady: false, recurringStatus: 'unavailable' });
      expect(copilot.getByRole('status')).toHaveTextContent(/Saldo atual não confirmado.*Recorrências indisponíveis/);
      expect(copilot.queryByText(/Assinaturas Ativas|Ritmo de uso do caixa/)).not.toBeInTheDocument();
    });
  });

  it('não inicia nem grava pontuação de desafio com histórico parcial, e reavalia com o gasto completo', async () => {
    const challenge: Challenge = {
      id: 'desafio-sintetico', category: 'Outros', targetPct: 20, baselineCents: 10000,
      deadlineDays: 30, startDate: '2025-01-01', endDate: '2025-01-31',
      xp: 0, status: 'active', schemaVersion: 1,
    };
    mockChallenges.mockReturnValue({ challenges: [challenge], loading: false, updateXP: updateChallengeXP, createChallenge: vi.fn(), deleteChallenge: vi.fn() });
    const partial = renderDashboard([], { historyCoverage: 'partial' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
    const goals = within(screen.getByRole('region', { name: 'Insights & Metas' }));
    expect(goals.getByText(/^Desafio de Economia pausado/)).toBeInTheDocument();
    expect(goals.queryByRole('button', { name: 'Novo desafio' })).not.toBeInTheDocument();
    expect(mockChallenges).not.toHaveBeenCalled();
    expect(updateChallengeXP).not.toHaveBeenCalled();
    partial.unmount();

    renderDashboard([transaction({ date: '2025-01-15', value_cents: cents(10050) })], { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Metas' }));
    expect(await screen.findByRole('button', { name: 'Novo desafio' })).toBeInTheDocument();
    await waitFor(() => expect(updateChallengeXP).toHaveBeenCalledWith('desafio-sintetico', 0, 'lost'));
    expect(updateChallengeXP.mock.calls.every(([, xp, status]) => xp === 0 && status === 'lost')).toBe(true);
  });

  const sampleMetrics: FinancialMetrics = {
    receita: 100, despesa: 80, ativos: 1000, ativosCents: 100000, passivos: 100,
    patrimonioLiquido: 900, custoFixoMensal: 25, taxaPoupanca: 20,
    endividamento: 10, comprometimento: 25, reservaMeses: 4,
  };

  it.each([
    [{ historyCoverage: 'partial' }, /Ainda faltam lançamentos/],
    [{ cashForecastBalanceReady: false }, /saldo atual não foi confirmado/],
    [{ healthDebtStatus: 'unavailable' }, /dívidas estão indisponíveis/],
  ] as const)('não mostra nem grava Saúde Financeira sem cobertura: %o', (availability, notice) => {
    mockUseFinancialMetrics.mockReturnValue({ metrics: sampleMetrics, loadingMetrics: false });
    renderDashboard([transaction({ value_cents: cents(8500) })], availability);
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    const health = within(screen.getByRole('region', { name: 'Saúde Financeira' }));
    expect(health.getAllByRole('status').find(el => el.textContent?.includes('Saúde Financeira'))).toHaveTextContent(notice);
    expect(health.queryByRole('region', { name: 'Score de Saúde' })).not.toBeInTheDocument();
    expect(health.queryByTestId('patrimonio-hero')).not.toBeInTheDocument();
    expect(mockScoreHistory).toHaveBeenLastCalledWith('uid-dashboard', null);
  });

  it.each([
    [20, '2026-12-10', '2026-11', '2026-12-14', 15000],
    [5, '2026-11-30', '2026-11', '2026-12-14', 22000],
    [20, '2026-12-10', '2026-11', '2026-12-40', 15000],
    [20, '2026-12-10', '2026-11', undefined, 15000],
  ] as const)('preserva dados realizados e pausa caixa e Saúde com fatura incerta (%s %s %s %s)', async (closingDay, chargeDate, competence, paymentDate, paymentCents) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 13, 12));
      navigationMonth = { currentMonth: 12, currentYear: 2026 };
      mockUseFinancialMetrics.mockReturnValue({ metrics: sampleMetrics, loadingMetrics: false });
      const card = { ...creditCardWithInvoice(22000), closingDay, dueDay: 27 };
      const charge = transaction({ id: 'charge', cardId: card.id, date: chargeDate, value_cents: cents(22000) });
      const state = (date: Transaction['date']) => {
        const txs = [charge, transaction({
          id: 'payment', cardId: card.id, date, paidInvoiceMonth: competence, value_cents: cents(paymentCents),
        })];
        const projected = projectCardInvoices({ cardId: card.id, closingDay, dueDay: 27,
          limitCents: cents(100000), transactions: txs, referenceDateISO: '2026-12-13' });
        const total = cents(projected.closedInvoiceCents + projected.currentInvoiceCents);
        expect(total).toBe(22000 - paymentCents);
        return { txs, props: { saldoIsCash: true, totalFaturaCents: total,
          creditCards: [{ ...card, metrics: { ...card.metrics, faturaCents: projected.currentInvoiceCents,
            closedInvoiceCents: projected.closedInvoiceCents, invoicePaymentOptions: projected.invoicePaymentOptions } }],
        } };
      };
      const pending = state(paymentDate as Transaction['date']);
      const view = renderDashboard(pending.txs, pending.props);
      const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
      expect(spending.getByRole('status')).toHaveTextContent(/Confira a data de pagamento da fatura/);
      expect(spending.queryByText(/R\$/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
      const health = within(screen.getByRole('region', { name: 'Saúde Financeira' }));
      expect(health.getByText(/Saúde Financeira pausada.*data de pagamento/)).toBeInTheDocument();
      expect(health.queryByTestId('patrimonio-hero')).not.toBeInTheDocument();
      expect(mockScoreHistory).toHaveBeenLastCalledWith('uid-dashboard', null);
      fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
      expect(await screen.findByLabelText('Fluxo de caixa semanal')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));

      const confirmed = state('2026-12-13');
      view.rerender(dashboardElement(confirmed.txs, confirmed.props));
      expect(screen.getByTestId('patrimonio-hero')).toBeInTheDocument();
      expect(mockScoreHistory).toHaveBeenLastCalledWith('uid-dashboard', sampleMetrics);
      fireEvent.click(screen.getByRole('button', { name: 'Aba Resumo' }));
      const confirmedSpending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
      expect(confirmedSpending.queryByRole('status')).not.toBeInTheDocument();
      expect(confirmedSpending.getAllByText(/R\$/).length).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('não grava o diagnóstico do mês se a consulta de dívidas retornou só parte da lista', () => {
    const now = new Date();
    navigationMonth = { currentMonth: now.getMonth() + 1, currentYear: now.getFullYear() };
    const complete = { loading: false, error: false, readyForEstimates: true };
    mockUseFinancialMetrics.mockReturnValue({ metrics: sampleMetrics, loadingMetrics: false });
    const coverage = getDashboardCommitmentsCoverage({
      requiresFullCount: true, debts: { ...complete, readyForEstimates: false },
      recurring: complete, cards: complete,
    });
    renderDashboard([transaction({ value_cents: cents(8500) })], coverage);
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    const health = within(screen.getByRole('region', { name: 'Saúde Financeira' }));
    expect(health.getByText(/As dívidas estão indisponíveis/)).toBeInTheDocument();
    expect(health.queryByTestId('patrimonio-hero')).not.toBeInTheDocument();
    expect(mockScoreHistory).toHaveBeenCalled();
    expect(mockScoreHistory.mock.calls.every(([, metrics]) => metrics === null)).toBe(true);
  });

  it('preserva o fluxo realizado mas pausa a estimativa e o valor para gastar com recorrências incompletas', () => {
    const complete = { loading: false, error: false, readyForEstimates: true };
    const coverage = getDashboardCommitmentsCoverage({
      requiresFullCount: true, debts: complete, recurring: { ...complete, readyForEstimates: false },
      cards: complete,
    });
    renderDashboard([transaction({ value_cents: cents(8500) })], coverage);
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    expect(spending.getByRole('status')).toHaveTextContent('Não foi possível conferir faturas ou despesas fixas.');
    expect(spending.queryByText(/R\$/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const weekly = within(screen.getByRole('region', { name: 'Fluxo de Caixa Semanal' }));
    expect(weekly.getByRole('status')).toHaveTextContent('Não foi possível carregar as recorrências.');
    expect(weekly.getByLabelText('Fluxo de caixa semanal')).toBeInTheDocument();
    expect(weekly.queryByText('Resultado estimado em 2 semanas')).not.toBeInTheDocument();
  });

  it('mostra mês anterior sem gravá-lo no score do mês atual', async () => {
    const now = new Date();
    const earlier = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    navigationMonth = { currentMonth: earlier.getMonth() + 1, currentYear: earlier.getFullYear() };
    const metrics = sampleMetrics;
    mockUseFinancialMetrics.mockReturnValue({ metrics, loadingMetrics: false });
    const past = renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    expect(await screen.findByRole('region', { name: 'Score de Saúde' })).toBeInTheDocument();
    expect(mockScoreHistory).toHaveBeenLastCalledWith('uid-dashboard', null);
    past.unmount();

    navigationMonth = { currentMonth: now.getMonth() + 1, currentYear: now.getFullYear() };
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
    expect(mockScoreHistory).toHaveBeenLastCalledWith('uid-dashboard', metrics);
  });

  it('Alertas não dizem "tudo sob controle" quando "Posso gastar hoje?" está comprometido (QF-07)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 10, 12));
      renderDashboard([transaction({ value_cents: cents(8500) })], { saldoIsCash: true, totalFaturaCents: cents(150000) });
      const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
      expect(spending.getByText('Comprometido')).toBeInTheDocument();
      const alerts = within(screen.getByRole('region', { name: 'Alertas e ações urgentes' }));
      expect(screen.queryByText('Alertas — Tudo sob controle')).not.toBeInTheDocument();
      expect(alerts.getByText('Nenhum orçamento estourado, fatura próxima ou despesa fixa vencendo.')).toBeInTheDocument();
      expect(alerts.getByRole('status')).toHaveTextContent('O saldo de hoje não cobre os compromissos considerados.');
    } finally {
      vi.useRealTimers();
    }
  });

  it('"Posso gastar hoje?" conta só a conta corrente e pede uma quando só há reserva', () => {
    const conta = (id: string, type: 'corrente' | 'poupanca', balance: number) => ({ id, name: id, type, balance: cents(balance) });
    const first = renderDashboard([transaction({ value_cents: cents(8500) })],
      { saldoIsCash: true, accounts: [conta('Dia a dia', 'corrente', 60000), conta('Reserva', 'poupanca', 40000)] });
    const spending = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    expect(spending.getByRole('button', { name: /^Conta corrente/ })).toBeInTheDocument();
    expect(spending.getByText(/^Fora da conta: R\$\s400,00 em poupança e investimentos\.$/)).toBeInTheDocument();
    first.unmount();

    renderDashboard([transaction({ value_cents: cents(8500) })],
      { saldoIsCash: true, accounts: [conta('Reserva', 'poupanca', 40000)] });
    const notice = within(screen.getByRole('region', { name: 'Posso gastar hoje?' }));
    expect(notice.getByRole('status')).toHaveTextContent('Cadastre sua conta corrente em Contas.');
    expect(notice.queryByText(/R\$/)).not.toBeInTheDocument();
  });

  it('rotula o período de cada card quando o topo mostra outro mês (QF-06)', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 18, 12));
      navigationMonth = { currentMonth: 10, currentYear: 2026 };
      const view = renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
      const note = screen.getByRole('note', { name: 'Período dos cards' });
      expect(note).toHaveTextContent('O resumo e a saúde financeira mostram outubro de 2026.');
      expect(note).toHaveTextContent('Saldo em Caixa, alertas, "Posso gastar hoje?" e os próximos 7 dias mostram hoje, 18/12.');
      const summary = within(screen.getByRole('region', { name: 'Resumo financeiro' }));
      expect(summary.getByRole('heading', { name: 'Resumo de outubro de 2026' })).toBeInTheDocument();
      expect(summary.getByText('Saúde financeira de outubro de 2026:')).toBeInTheDocument();
      expect(summary.getByText('Hoje')).toBeInTheDocument();
      fireEvent.click(within(note).getByRole('button', { name: 'Ver o mês atual' }));
      expect(setCurrentYearMock).toHaveBeenCalledWith(2026);
      expect(setCurrentMonthMock).toHaveBeenCalledWith(12);
      view.unmount();

      navigationMonth = { currentMonth: 12, currentYear: 2026 };
      renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
      expect(screen.queryByRole('note', { name: 'Período dos cards' })).not.toBeInTheDocument();
      expect(screen.getByRole('heading', { name: 'Resumo de dezembro de 2026' })).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('mostra uma parte de Hoje por vez, conforme a página escolhida', async () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
    const regions = () => ['Resumo financeiro', 'Insights & Metas', 'Saúde Financeira', 'Análises & Projeções']
      .filter(name => screen.queryByRole('region', { name }));
    expect(regions()).toEqual(['Resumo financeiro']);
    for (const [tab, region] of [['Metas', 'Insights & Metas'], ['Saúde', 'Saúde Financeira'], ['Projeções', 'Análises & Projeções'], ['Resumo', 'Resumo financeiro']]) {
      await act(async () => { fireEvent.click(screen.getByRole('button', { name: `Aba ${tab}` })); });
      expect(regions()).toEqual([region]);
    }
    expect(screen.queryByRole('button', { name: /^Expandir/ })).not.toBeInTheDocument();
  });

  it('não monta briefing sem permissão mesmo com histórico completo', () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { briefingAllowed: false, historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    expect(screen.queryByTestId('proactive-briefing')).not.toBeInTheDocument();
  });

  it.each([
    ['loading', /Carregando histórico para os indicadores/],
    ['filtered', /Indicadores e gráficos pausados.*Remova os filtros/],
    ['unavailable', /Indicadores e gráficos indisponíveis/],
  ] as const)('não mostra totais locais se o histórico está %s', async (historyCoverage, notice) => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage, onLoadMoreHistory: vi.fn() });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    expect(await screen.findByText(notice)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Evolução' }));
    expect(screen.getByText(notice)).toBeInTheDocument();
    expect(screen.queryByTestId('kpi-cards')).not.toBeInTheDocument();
    expect(screen.queryByTestId('wealth-kpis')).not.toBeInTheDocument();
    expect(screen.queryByTestId('dashboard-charts')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Carregar mais lançamentos' })).not.toBeInTheDocument();
  });

  it.each([false, true])('oferece paginação exclusiva no histórico parcial (carregando=%s)', async historyLoadingMore => {
    const onLoadMoreHistory = vi.fn().mockResolvedValue(undefined);
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'partial', historyLoadingMore, onLoadMoreHistory });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const button = await screen.findByRole('button', { name: historyLoadingMore ? 'Carregando lançamentos…' : 'Carregar mais lançamentos' });
    if (historyLoadingMore) expect(button).toBeDisabled();
    fireEvent.click(button);
    expect(onLoadMoreHistory).toHaveBeenCalledTimes(historyLoadingMore ? 0 : 1);
    fireEvent.click(screen.getByRole('button', { name: 'Evolução' }));
    expect(screen.queryByTestId('dashboard-charts')).not.toBeInTheDocument();
  });

  it('libera os gráficos e mostra o período selecionado com histórico completo', async () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    fireEvent.click(screen.getByRole('button', { name: 'Evolução' }));
    expect(await screen.findByTestId('dashboard-charts')).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Projeção de Fluxo de Caixa' })).not.toBeInTheDocument();
    expect(screen.getByTestId('wealth-kpis')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '30 dias' })).toHaveAttribute('aria-pressed', 'true');
  });

  it.each([
    ['loading', /Carregando histórico para a projeção/],
    ['partial', /Projeção de caixa pausada.*faltam lançamentos/],
    ['filtered', /Projeção de caixa pausada.*Remova os filtros/],
    ['unavailable', /Projeção de caixa indisponível/],
  ] as const)('não monta a projeção com histórico %s', async (historyCoverage, notice) => {
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const region = within(await screen.findByRole('region', { name: 'Projeção de Fluxo de Caixa' }));
    expect(region.getByRole('status')).toHaveTextContent(notice);
    expect(region.queryByTestId('forecast-widget')).not.toBeInTheDocument();
  });

  it('só monta a previsão com histórico completo e não vazio', async () => {
    const empty = renderDashboard([], { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const region = within(await screen.findByRole('region', { name: 'Projeção de Fluxo de Caixa' }));
    expect(region.getByRole('status')).toHaveTextContent('Sem lançamentos para estimar o fluxo de caixa.');
    expect(region.queryByTestId('forecast-widget')).not.toBeInTheDocument();
    empty.unmount();
    renderDashboard([transaction({ value_cents: cents(8500) })], { historyCoverage: 'complete' });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const populated = within(await screen.findByRole('region', { name: 'Projeção de Fluxo de Caixa' }));
    expect(await populated.findByTestId('forecast-widget')).toBeInTheDocument();
    expect(populated.queryByRole('status')).not.toBeInTheDocument();
  });
  it('não mostra projeção nem risco no briefing quando falta o saldo de referência', async () => {
    renderDashboard([transaction({ value_cents: cents(8500) })], {
      historyCoverage: 'complete', briefingAllowed: true, cashForecastBalanceReady: false,
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aba Projeções' }));
    const region = within(await screen.findByRole('region', { name: 'Projeção de Fluxo de Caixa' }));
    expect(region.getByRole('status')).toHaveTextContent('Não foi possível confirmar o saldo de referência');
    expect(region.queryByTestId('forecast-widget')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Aba Saúde' }));
    expect(await screen.findByTestId('proactive-briefing')).toHaveAttribute('data-projection', 'false');
  });

});

describe('H0.1 · modo privacidade na Home', () => {
  const MONEY = /\d{1,3}(?:\.\d{3})*,\d{2}/;

  /** Texto visível + atributos lidos por leitor de tela, dica e gráfico. */
  function exposedMoney(container: HTMLElement): string[] {
    const found: string[] = [];
    const text = container.textContent ?? '';
    for (const m of text.matchAll(new RegExp(MONEY, 'g'))) found.push(`texto: ${m[0]}`);
    container.querySelectorAll('*').forEach(el => {
      for (const attr of ['aria-label', 'aria-valuetext', 'aria-description', 'title', 'alt', 'value']) {
        const v = el.getAttribute(attr);
        if (v && MONEY.test(v)) found.push(`${el.tagName.toLowerCase()}[${attr}]: ${v}`);
      }
    });
    return found;
  }

  beforeEach(() => {
    vi.clearAllMocks();
    navigationMonth = { currentMonth: 5, currentYear: 2026 };
    mockChallenges.mockReturnValue({ challenges: [], loading: false, updateXP: updateChallengeXP, createChallenge: vi.fn(), deleteChallenge: vi.fn() });
    mockUseFinancialMetrics.mockReturnValue({ metrics: null, loadingMetrics: false });
    mockUseBudgets.mockReturnValue({ budgets: [budget({ targetAmountCents: cents(10000) })], insights: [], loading: false, addBudget: vi.fn(), removeBudget: vi.fn(), updateBudget: vi.fn() });
  });

  it('com a privacidade ligada, nenhum valor em reais aparece no texto nem em atributos', () => {
    localStorage.setItem('quantum_privacy_mode', 'true');
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 4, 28, 12));
      const txs = [
        transaction({ id: 'tx-a', date: '2026-05-10', type: 'entrada', value_cents: cents(345678) }),
        transaction({ id: 'tx-b', date: '2026-05-20', category: 'Alimentação', value_cents: cents(8500) }),
        transaction({ id: 'tx-c', date: '2026-05-25', cardId: 'agenda-card', value_cents: cents(12000) }),
      ];
      const { container } = renderDashboard(txs, {
        creditCards: [creditCardWithInvoice(12000)], creditCardScheduleStatus: 'ready', totalFaturaCents: cents(12000),
        recurringTasks: [{ id: 'privado', description: 'Compromisso privado fictício', type: 'saida', active: true,
          value: 125, value_cents: cents(12500), category: 'Moradia', dueDay: 1, frequency: 'mensal' }],
        saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
      });
      expect(exposedMoney(container)).toEqual([]);
      // H0.1c: a tela continua inteira, só com os valores trocados.
      expect(screen.getByRole('region', { name: 'Posso gastar hoje?' })).toBeVisible();
      expect(container.textContent).toContain('R$ ••••');
    } finally {
      vi.useRealTimers();
      localStorage.removeItem('quantum_privacy_mode');
    }
  });

  it('controle: sem a privacidade, os mesmos dados mostram valores (o teste enxerga o vazamento)', () => {
    localStorage.removeItem('quantum_privacy_mode');
    const { container } = renderDashboard([transaction({ id: 'tx-b', value_cents: cents(8500) })], {
      saldoIsCash: true, cashForecastBalanceReady: true, spendingCommitmentsStatus: 'ready',
    });
    expect(exposedMoney(container).length).toBeGreaterThan(0);
  });
});
