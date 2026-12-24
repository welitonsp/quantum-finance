import { useMemo, useCallback, useEffect, useState, lazy, Suspense, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2, Activity, ChevronRight, Landmark, Info, Target,
} from 'lucide-react';

import { useNavigation } from '../contexts/NavigationContext';
import { usePrivacy } from '../contexts/PrivacyContext';
import { PrivateMoneyWorkspace } from './PrivateMoneyWorkspace';
import { useDashboardData } from '../hooks/useFinancialData';
import ProactiveBriefing from './ProactiveBriefing';
import OneTouchActionsCard from './OneTouchActionsCard';
// Widgets analíticos pesados (gráficos) — code-split via lazy; só carregam ao expandir
// as seções recolhíveis "Saúde Financeira & Insights" / "Análises & Projeções" (PR 8).
const ForecastWidget   = lazy(() => import('./ForecastWidget'));
const SurvivalHeatmap  = lazy(() => import('./SurvivalHeatmap'));
const WealthKPIs       = lazy(() => import('./WealthKPIs'));
const DashboardCharts  = lazy(() => import('./DashboardCharts'));
import {
  calcStatus,
  calculateBudgetAlerts,
  resolveSavingsGoalPercent,
} from '../utils/dashboardUtils';
import { useForecast } from '../hooks/useForecast';
import { useBudgets } from '../hooks/useBudgets';
import { pendingRecurringIncomeCents } from '../lib/recurringIncome';
import KPICards from './KPICards';
import type { Transaction, ModuleBalances, CategoryDataPoint, Account, RecurringTask } from '../shared/types/transaction';
import { fromCentavos, toCentavos, type Centavos } from '../shared/types/money';
import { getTransactionAbsCentavos, isExpense, isIncome, isInvestmentMovement } from '../utils/transactionUtils';
import { useFinancialMetrics } from '../hooks/useFinancialMetrics';
import type { CreditCardWithMetrics } from '../shared/types/transaction';
import QuantumCopilotCards from './QuantumCopilotCards';
import { useQuantumCopilot } from '../hooks/useQuantumCopilot';
import { useScoreHistory } from '../hooks/useScoreHistory';
import { computeHealthScore, heroStatusFromScore } from '../lib/healthScore';
const FinancialHealthScore = lazy(() => import('./FinancialHealthScore'));
import WeeklyCashflowWidget from './WeeklyCashflowWidget';
import { useWeeklyCashflow } from '../hooks/useWeeklyCashflow';
// EconomyChallengeWidget/GoalsPanel — code-split via lazy (reduz o bundle eager do
// dashboard, mesmo padrão dos widgets analíticos acima; P2 hardening — listeners).
const EconomyChallengeWidget = lazy(() => import('./EconomyChallengeWidget'));
const GoalsPanel = lazy(() => import('./GoalsPanel'));
import AnomalyAlerts from './AnomalyAlerts';
import CentroComandoWidget from './CentroComandoWidget';
import { cardsWithUnconfirmedInvoicePayments, hasUnconfirmedCurrentInvoiceTotal, projectCardInvoices } from '../lib/cardProjection';
import { todayLocalISO } from '../shared/lib/txDate';
import { DashboardSection, Spinner } from '../shared/components/ui';
import type { TimeRange } from '../hooks/useFinancialData';
import type { UserCategory } from '../shared/schemas/categorySchemas';
import { DashboardHero } from './dashboard/DashboardHero';
import { onlyReserveAccounts, reserveCents, useSpendingPower } from '../hooks/useSpendingPower';
import { buildForecastEvents } from '../features/simulation/forecastMonteCarlo';
import { SpendingPowerBadge } from './dashboard/SpendingPowerBadge';
import { DailyBriefingCard, type BudgetProposalPresentation } from './dashboard/DailyBriefingCard';
import { ActionConfirmationSheet } from '../features/ai-agent/ActionConfirmationSheet';
import { useAgentAction } from '../hooks/useAgentAction';
import type { ActionProposal } from '../shared/schemas/agentSchemas';
import { SpendingPaceCard } from './dashboard/SpendingPaceCard';
import { RecentTransactionsCard } from './dashboard/RecentTransactionsCard';
import { buildSpendingPace } from '../lib/spendingPace';
import { usePayrollPayments } from '../features/remuneracao/usePayrollReference';
import { UpcomingEventsStrip } from './dashboard/UpcomingEventsStrip';
import { OverdueBillsNotice } from '../features/bills/OverdueBillsNotice';
import { StaleStatementsNotice } from '../features/home/StaleStatementsNotice';
import type { StatementSource } from '../features/home/model/staleStatements';
import type { UserCategoryRule } from '../hooks/useCategoryRules';
const ImportButton = lazy(() => import('../features/transactions/ImportButton'));
import { DATA_BACKEND } from '../shared/config/backend';
import { CrisisModeCard } from './dashboard/CrisisModeCard';
import { PatrimonioHeroCard } from './dashboard/PatrimonioHeroCard';

/** Partes da tela Hoje. Cada uma é uma página com aba e endereço próprios. */
export type DashboardView = 'resumo' | 'metas' | 'saude' | 'projecoes';

interface Props {
  view?: DashboardView;
  user: { uid: string } | null;
  transactions: Transaction[];
  allTransactions: Transaction[];
  loading: boolean;
  moduleBalances: ModuleBalances | null;
  categoryData?: CategoryDataPoint[];
  topExpensesData?: CategoryDataPoint[];
  monthlyGoal: { percent?: number } | number | null;
  setMonthlyGoal: (goal: number) => void;
  onSaveTransaction: (tx: Partial<Transaction>) => Promise<void>;
  onEditTransaction?: (tx: Transaction) => void;
  onDeleteRequest?: (tx: Transaction | null) => void;
  onBatchDelete?: (ids: string[]) => Promise<void> | void;
  isFormOpen: boolean;
  setIsFormOpen: (v: boolean) => void;
  transactionToEdit: Transaction | null;
  setTransactionToEdit: (tx: Transaction | null) => void;
  onCloseForm?: () => void;
  accounts: Account[];
  recurringTasks: RecurringTask[];
  categories?: UserCategory[];
  /** Levantado em App.tsx (única fonte do listener onSnapshot de creditCards). */
  creditCards: CreditCardWithMetrics[];
  totalFaturaCents: Centavos;
  /** Saldo restante das dívidas ativas (módulo Dívidas), em centavos. */
  debtsRemainingCents?: Centavos;
  /** true quando o saldo é o de caixa de hoje (cash_position); a fatura aberta ainda vai sair dele. */
  saldoIsCash?: boolean;
  cashForecastBalanceReady?: boolean;
  spendingCommitmentsStatus?: 'loading' | 'unavailable' | 'ready';
  creditCardScheduleStatus?: 'loading' | 'unavailable' | 'ready';
  recurringStatus?: 'loading' | 'unavailable' | 'ready';
  healthDebtStatus?: 'loading' | 'unavailable' | 'ready';
  monthlyTotalsStatus?: 'partial' | 'unavailable' | undefined;
  briefingAllowed?: boolean;
  historyCoverage?: 'loading' | 'partial' | 'filtered' | 'unavailable' | 'complete';
  historyLoadingMore?: boolean;
  onLoadMoreHistory?: () => Promise<void>;
  /** Importa o extrato (mesmo fluxo de Movimentações); liga o botão do aviso de extrato atrasado. */
  onBatchImport?: ComponentProps<typeof ImportButton>['onImportTransactions'];
  userRules?: UserCategoryRule[];
}

const PERIOD_FORMATTER = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const TODAY_FORMATTER = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

const containerVariants = {
  hidden:  { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.15, delayChildren: 0.1 } },
};

const itemVariants = {
  hidden:  { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 80, damping: 15 } },
};

const PAGE_LINK = 'flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-quantum-border bg-quantum-card px-4 py-2.5 text-sm font-semibold text-quantum-accent transition-colors hover:border-quantum-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent';

const TIME_RANGE_LABELS: { value: TimeRange; label: string }[] = [
  { value: '7d',  label: '7 dias'  },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: 'all', label: 'Tudo'    },
];

export default function DashboardContent({
  view = 'resumo',
  user,
  transactions,
  allTransactions,
  loading,
  moduleBalances,
  monthlyGoal,
  onEditTransaction,
  setIsFormOpen,
  setTransactionToEdit,
  accounts,
  recurringTasks,
  categories = [],
  creditCards,
  totalFaturaCents,
  debtsRemainingCents,
  saldoIsCash = false,
  cashForecastBalanceReady = true,
  spendingCommitmentsStatus = 'ready',
  creditCardScheduleStatus = 'ready',
  recurringStatus = 'ready',
  healthDebtStatus = 'ready',
  monthlyTotalsStatus,
  briefingAllowed = false,
  historyCoverage = 'loading',
  historyLoadingMore = false,
  onLoadMoreHistory,
  onBatchImport,
  userRules,
}: Props) {
  const { currentMonth, currentYear, setCurrentPage, setCurrentMonth, setCurrentYear } = useNavigation();
  const { isPrivacyMode } = usePrivacy();
  const payrollPayments = usePayrollPayments(user?.uid ?? '', recurringTasks, view === 'resumo' && !isPrivacyMode);
  // ── Hero metrics from existing moduleBalances prop ────────────────────────
  const saldo    = moduleBalances?.geral?.saldo    ?? 0;
  const receitas = moduleBalances?.geral?.receitas ?? 0;
  const despesas = moduleBalances?.geral?.despesas ?? 0;

  // Shared transaction set used by both forecast and budgets
  const txSet = allTransactions.length > 0 ? allTransactions : transactions;

  // Aplicações menos resgates do mês escolhido: fora de entradas e saídas,
  // mostrado à parte no hero (decisão de 04/12/2026).
  const investidoMes = useMemo(() => {
    const prefix = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    let cents = 0;
    for (const tx of txSet) {
      if (!(tx.date ?? '').startsWith(prefix) || !isInvestmentMovement(tx)) continue;
      if (isExpense(tx.type)) cents += getTransactionAbsCentavos(tx);
      else if (isIncome(tx.type)) cents -= getTransactionAbsCentavos(tx);
    }
    return fromCentavos(cents);
  }, [txSet, currentMonth, currentYear]);

  // Estado dos dados financeiros (mesma condição do OnboardingWizard: 0 contas e
  // 0 transações). 'empty' só depois do primeiro snapshot — enquanto carrega não
  // exibimos nem o estado neutro nem os alertas, para não piscar "Sem dados" para
  // quem tem dados. Sem dados, nada de score, modo crise, risco de ruína ou
  // "meta atrasada": esses números seriam fictícios.
  // Limitação: só `loading` (transações) chega a este componente; o loading de
  // contas fica em App.tsx (`loadingAccounts`).
  const financialDataStatus: 'loading' | 'empty' | 'ready' =
    accounts.length > 0 || txSet.length > 0 ? 'ready' : loading ? 'loading' : 'empty';
  const hasFinancialData = financialDataStatus === 'ready';
  const cashForecastNotice = historyCoverage === 'loading' ? 'Carregando histórico para a projeção de caixa…'
    : historyCoverage === 'filtered' ? 'Projeção de caixa pausada. Remova os filtros em Movimentações.'
    : historyCoverage === 'partial' ? 'Projeção de caixa pausada. Ainda faltam lançamentos no histórico.'
    : historyCoverage === 'unavailable' ? 'Projeção de caixa indisponível. O histórico não pôde ser carregado.'
    : txSet.length === 0 ? 'Sem lançamentos para estimar o fluxo de caixa.'
    : !cashForecastBalanceReady ? 'Projeção de caixa pausada. Não foi possível confirmar o saldo de referência.'
    : null;

  const historyReady = historyCoverage === 'complete';
  const statementSources = useMemo<StatementSource[]>(() => [
    ...accounts
      .filter(a => a.type === 'corrente' || a.type === 'poupanca')
      .map(a => ({ kind: 'account' as const, id: a.id, name: a.name })),
    ...creditCards
      .filter(c => c.active !== false)
      .map(c => ({ kind: 'card' as const, id: c.id, name: c.name })),
  ], [accounts, creditCards]);
  const todayISO = todayLocalISO();
  const cardsWithUnconfirmedPayment = useMemo(
    () => historyReady ? cardsWithUnconfirmedInvoicePayments(txSet, todayISO) : new Set<string>(),
    [historyReady, txSet, todayISO],
  );
  const currentInvoiceTotalUnconfirmed = useMemo(
    () => historyReady && hasUnconfirmedCurrentInvoiceTotal(creditCards, txSet, todayISO, cardsWithUnconfirmedPayment),
    [historyReady, creditCards, txSet, todayISO, cardsWithUnconfirmedPayment],
  );
  const briefingHasUnconfirmedInvoice = useMemo(() => {
    if (!briefingAllowed || !saldoIsCash || !cashForecastBalanceReady || spendingCommitmentsStatus !== 'ready'
      || cardsWithUnconfirmedPayment.size === 0) return false;
    const referenceDay = new Date(`${todayISO}T12:00:00`);
    return creditCards.some(card => {
      if (!cardsWithUnconfirmedPayment.has(card.id)) return false;
      // A opção aberta some dos indicadores quando o pagamento cobre toda a fatura.
      const confirmed = projectCardInvoices({
        cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay,
        limitCents: card.metrics.limitCents, transactions: txSet,
        referenceDateISO: todayISO, paymentCutoff: 'reference-date',
      });
      const before = buildForecastEvents([], [card], referenceDay)[0];
      const after = buildForecastEvents([], [{ metrics: confirmed }], referenceDay)[0];
      return before?.amount !== after?.amount || before?.day !== after?.day;
    });
  }, [briefingAllowed, saldoIsCash, cashForecastBalanceReady, spendingCommitmentsStatus, cardsWithUnconfirmedPayment,
    creditCards, todayISO, txSet]);

  // Saldo de caixa: salário, recorrentes e faturas entram no Monte Carlo no dia
  // em que acontecem (em vez de diluídos na média diária).
  const briefingNeedsCommitments = saldoIsCash && (spendingCommitmentsStatus !== 'ready' || briefingHasUnconfirmedInvoice);
  const forecastEvents = useMemo(
    () => (saldoIsCash && !briefingNeedsCommitments ? buildForecastEvents(recurringTasks, creditCards, new Date(`${todayISO}T12:00:00`)) : undefined),
    [saldoIsCash, briefingNeedsCommitments, recurringTasks, creditCards, todayISO],
  );

  // No saldo de caixa, omitir compromissos não confirmados não equivale a zero.
  const briefingForecastAvailable = historyCoverage === 'complete' && cashForecastBalanceReady && !briefingNeedsCommitments;
  const forecast = useForecast(txSet, saldo, 30, forecastEvents, briefingAllowed && briefingForecastAvailable);

  // Budget insights — lifted here so ProactiveBriefing and BudgetWidget share one subscription
  const { budgets, insights: budgetInsights, loading: budgetsLoading } = useBudgets(user?.uid ?? '', txSet, { historyComplete: historyReady });
  const dailyBriefingNotice = historyCoverage === 'loading' ? 'Carregando histórico para o Briefing de Hoje…'
    : historyCoverage === 'filtered' ? 'Briefing de Hoje pausado. Remova os filtros em Movimentações.'
    : historyCoverage === 'partial' ? 'Briefing de Hoje pausado. Ainda faltam lançamentos no histórico.'
    : historyCoverage === 'unavailable' ? 'Briefing de Hoje indisponível. O histórico não pôde ser carregado.'
    : null;
  const budgetCoverageNotice = historyCoverage === 'loading' ? 'Carregando lançamentos para conferir os orçamentos…'
    : historyCoverage === 'filtered' ? 'Orçamentos pausados. Remova os filtros em Movimentações.'
    : historyCoverage === 'partial' ? 'Orçamentos pausados. Ainda faltam lançamentos no histórico.'
    : historyCoverage === 'unavailable' ? 'Orçamentos indisponíveis. O histórico não pôde ser carregado.'
    : null;
  const budgetAlerts = useMemo(
    () => budgetCoverageNotice === null ? calculateBudgetAlerts(budgets, txSet) : [],
    [budgets, txSet, budgetCoverageNotice],
  );

  const patrimonio = moduleBalances?.geral?.patrimonio ?? saldo;
  const dividas    = moduleBalances?.geral?.dividas    ?? 0;
  const metaEcon   = resolveSavingsGoalPercent(monthlyGoal);

  const st = useMemo(
    () => calcStatus(saldo, receitas, despesas, patrimonio, dividas, metaEcon),
    [saldo, receitas, despesas, patrimonio, dividas, metaEcon],
  );

  const { score, goalProgress } = st;

  const currentYYYYMM = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
  const today = new Date();
  const todayYYYYMM = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;
  // QF-06: cada card diz a que período se refere. Saldo, alertas, "Posso gastar
  // hoje?" e os próximos 7 dias são sempre de hoje; o resumo e o score seguem o mês do topo.
  const monthBudgetCount = budgets.filter(b => b.month === todayYYYYMM).length;
  const monthBudgetAlertCount = budgetAlerts.filter(a => a.month === todayYYYYMM).length;
  const viewingOtherMonth = currentYYYYMM !== todayYYYYMM;
  const periodLabel = PERIOD_FORMATTER.format(new Date(currentYear, currentMonth - 1, 1));
  const todayShortLabel = TODAY_FORMATTER.format(today);

  // Salário e outras receitas fixas que ainda vão cair neste mês: sem isso a
  // projeção de fim de mês só via o gasto e ficava pessimista (achado de QA).
  const pendingIncomeCents = useMemo(
    () => pendingRecurringIncomeCents(recurringTasks, todayYYYYMM),
    [recurringTasks, todayYYYYMM],
  );

  // Derive a mesma data civil do cabeçalho: não mantenha a divisão do mês anterior
  // quando o painel re-renderiza depois de uma virada de dia.
  const daysInMonth = new Date(today.getFullYear(), today.getMonth() + 1, 0).getDate();
  const remainingDays = Math.max(0, daysInMonth - today.getDate());

  const spendingPowerNotice = historyCoverage === 'loading' ? 'Carregando lançamentos para calcular a estimativa…'
    : historyCoverage === 'partial' ? 'Ainda faltam lançamentos para calcular a estimativa.'
    : historyCoverage === 'filtered' ? 'Remova os filtros em Movimentações para calcular a estimativa.'
    : historyCoverage === 'unavailable' ? 'O histórico não pôde ser carregado.'
    : !cashForecastBalanceReady ? 'Não foi possível confirmar o saldo atual.'
    : spendingCommitmentsStatus === 'loading' ? 'Carregando faturas e despesas fixas…'
    : spendingCommitmentsStatus === 'unavailable' ? 'Não foi possível conferir faturas ou despesas fixas.'
    : saldoIsCash && currentInvoiceTotalUnconfirmed ? 'Confira a data de pagamento da fatura para calcular quanto você pode gastar.'
    : saldoIsCash && onlyReserveAccounts(accounts) ? 'Cadastre sua conta corrente em Contas. Poupança e investimentos não entram neste cálculo.'
    : null;
  const spendingPower = useSpendingPower({
    saldo,
    recurringTasks,
    cardInvoiceCents: totalFaturaCents,
    currentYYYYMM: todayYYYYMM,
    subtractCardInvoice: saldoIsCash,
    reservedCents: saldoIsCash ? reserveCents(accounts) : 0 as Centavos,
  });

  const { metrics, loadingMetrics } = useFinancialMetrics(
    user?.uid ?? '',
    allTransactions,
    accounts,
    currentMonth,
    currentYear,
    totalFaturaCents,
    debtsRemainingCents,
  );

  const canonicalScore = metrics ? computeHealthScore(metrics) : score;
  // Status/cor/rec seguem a mesma fonte do score exibido (canônico quando há métricas).
  const { status, color, rec } = metrics ? heroStatusFromScore(canonicalScore) : st;
  const StatusIcon  = status === 'CRÍTICO' ? AlertTriangle : status === 'ATENÇÃO' ? Activity : CheckCircle2;
  // Caixa consolidado do servidor independe da paginação do extrato; no
  // modo legado, o saldo calculado usa o extrato local e precisa de cobertura.
  const heroBalanceReady = cashForecastBalanceReady && (saldoIsCash || historyReady);
  const heroBalanceNotice = !heroBalanceReady
    ? (historyCoverage === 'loading' ? 'Carregando saldo atual…' : 'Saldo atual não confirmado.')
    : undefined;
  const heroDiagnosisReady = heroBalanceReady && historyReady
    && !monthlyTotalsStatus && spendingCommitmentsStatus === 'ready' && healthDebtStatus === 'ready'
    && !currentInvoiceTotalUnconfirmed;
  const incomeDelta = receitas > 0 ? ((receitas - despesas) / receitas * 100) : 0;

  // QF-07: uma só leitura dos avisos da primeira dobra. Se outro card já avisa,
  // o painel de Alertas não pode dizer "tudo sob controle" ao lado dele.
  const heroScoreShown = hasFinancialData && heroDiagnosisReady;
  const spendingPowerShown = hasFinancialData && spendingPowerNotice === null;
  const foldWarning: string | null =
    spendingPowerShown && spendingPower.zone === 'danger'
      ? `O saldo ${spendingPower.reservedCents ? 'da conta corrente' : 'de hoje'} não cobre as faturas e despesas fixas do mês. Veja "Posso gastar hoje?".`
      : spendingPowerShown && spendingPower.zone === 'caution'
        ? 'Sobra pouco do saldo depois das faturas e despesas fixas. Veja "Posso gastar hoje?".'
        : !viewingOtherMonth && heroScoreShown && !monthlyTotalsStatus && despesas > receitas
          ? 'Neste mês saiu mais dinheiro do que entrou. Veja o resumo do mês.'
          : !viewingOtherMonth && heroScoreShown && (status === 'ATENÇÃO' || status === 'CRÍTICO')
            ? 'A saúde financeira do mês pede atenção.'
            : null;

  const badgeColor = ({
    emerald: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20',
    amber:   'bg-amber-500/10 text-amber-400 border-amber-500/20',
    red:     'bg-red-500/10 text-red-400 border-red-500/20',
  } as Record<string, string>)[color] ?? '';

  const glowColor = ({
    emerald: 'bg-emerald-500',
    amber:   'bg-amber-500',
    red:     'bg-red-500',
  } as Record<string, string>)[color] ?? 'bg-emerald-500';

  const handleEditTx = useCallback((t: Transaction) => {
    if (onEditTransaction) {
      onEditTransaction(t);
    } else {
      setTransactionToEdit(t);
      setIsFormOpen(true);
    }
  }, [onEditTransaction, setTransactionToEdit, setIsFormOpen]);

  const spendingPace = useMemo(
    () => historyReady ? buildSpendingPace(txSet, currentMonth, currentYear, todayISO) : null,
    [historyReady, txSet, currentMonth, currentYear, todayISO],
  );
  // Com filtro ativo ou leitura falha, a lista não seria a das últimas de verdade.
  const recentReady = historyCoverage === 'complete' || historyCoverage === 'partial';

  // ── Dashboard data hook (real-time, with timeRange) ───────────────────────
  const {
    kpis,
    timelineData,
    categoryData: dashCategoryData,
    timeRange,
    setTimeRange,
    loading: dashLoading,
  // FIX: single source of truth for transactions
  } = useDashboardData(allTransactions, loading, categories);

  const healthCoverageNotice = historyCoverage === 'loading' ? 'Carregando histórico para a Saúde Financeira…'
    : historyCoverage === 'filtered' ? 'Saúde Financeira pausada. Remova os filtros em Movimentações.'
    : historyCoverage === 'partial' ? 'Saúde Financeira pausada. Ainda faltam lançamentos no histórico.'
    : historyCoverage === 'unavailable' ? 'Saúde Financeira indisponível. O histórico não pôde ser carregado.'
    : !heroBalanceReady ? 'Saúde Financeira pausada. O saldo atual não foi confirmado.'
    : monthlyTotalsStatus ? 'Saúde Financeira pausada. Os totais do mês não foram confirmados.'
    : healthDebtStatus === 'loading' ? 'Carregando dívidas para a Saúde Financeira…'
    : healthDebtStatus === 'unavailable' ? 'Saúde Financeira pausada. As dívidas estão indisponíveis.'
    : spendingCommitmentsStatus === 'loading' ? 'Carregando compromissos para a Saúde Financeira…'
    : spendingCommitmentsStatus === 'unavailable' ? 'Saúde Financeira pausada. Os compromissos estão indisponíveis.'
    : currentInvoiceTotalUnconfirmed ? 'Saúde Financeira pausada. Confira a data de pagamento da fatura.'
    : null;
  // O hook grava sob a chave do mês atual. Nunca envie métricas de outro mês
  // nem números calculados durante carregamento/falha das fontes.
  const currentScoreMetrics = heroDiagnosisReady && currentYYYYMM === todayYYYYMM ? metrics : null;
  const { history: scoreHistory } = useScoreHistory(user?.uid ?? '', currentScoreMetrics);

  const copilotCoverageNotice = [
    historyCoverage === 'loading' ? 'Carregando histórico.'
      : historyCoverage === 'partial' ? 'Histórico incompleto: avaliações de gastos pausadas.'
      : historyCoverage === 'filtered' ? 'Histórico filtrado: avaliações de gastos pausadas.'
      : historyCoverage === 'unavailable' ? 'Histórico indisponível: avaliações de gastos pausadas.'
      : '',
    historyReady && !heroBalanceReady ? 'Saldo atual não confirmado: ritmo de uso do caixa indisponível.' : '',
    recurringStatus === 'loading' ? 'Carregando recorrências.'
      : recurringStatus === 'unavailable' ? 'Recorrências indisponíveis: assinaturas não avaliadas.'
      : '',
  ].filter(Boolean).join(' ');
  const { insights: copilotInsights } = useQuantumCopilot({
    uid: user?.uid ?? '',
    transactions: allTransactions,
    recurringTasks,
    balance: heroBalanceReady ? saldo : null,
    timeRange,
    historyReady,
    recurringReady: recurringStatus === 'ready',
  });

  const challengeCoverageNotice = historyCoverage === 'loading' ? 'Carregando histórico para o Desafio de Economia…'
    : historyCoverage === 'filtered' ? 'Desafio de Economia pausado. Remova os filtros em Movimentações.'
    : historyCoverage === 'partial' ? 'Desafio de Economia pausado. Ainda faltam lançamentos no histórico.'
    : 'Desafio de Economia indisponível. Não foi possível carregar o histórico.';
  const weeklyHistoryNotice = historyCoverage === 'loading' ? 'Carregando histórico semanal…'
    : historyCoverage === 'filtered' ? 'Remova os filtros em Movimentações para ver o fluxo semanal.'
    : historyCoverage === 'partial' ? 'Ainda faltam lançamentos. Histórico semanal e estimativa pausados.'
    : historyCoverage === 'unavailable' ? 'Não foi possível carregar o histórico semanal.'
    : undefined;
  const weeklyRecurringNotice = recurringStatus === 'loading' ? 'Carregando recorrências para a estimativa…'
    : recurringStatus === 'unavailable' ? 'Estimativa pausada. Não foi possível carregar as recorrências.'
    : undefined;
  const { weeks: cashflowWeeks, futureEvents } = useWeeklyCashflow(allTransactions, recurringTasks);

  // ── Insight → ActionProposal (create_budget via DailyBriefingCard) ───────────
  const [projectionPart, setProjectionPart] = useState<'previsao' | 'evolucao'>('previsao');
  const [insightProposal, setInsightProposal] = useState<{
    proposal: ActionProposal;
    title: string;
    question: string;
    rows: BudgetProposalPresentation['rows'];
  } | null>(null);

  const { status: insightAgentStatus, error: insightAgentError, runAction: runInsightAction, reset: resetInsightAgent } = useAgentAction();

  useEffect(() => {
    if (dailyBriefingNotice !== null) setInsightProposal(null);
  }, [dailyBriefingNotice]);

  const handleInsightPropose = useCallback((
    proposal: ActionProposal,
    pres: BudgetProposalPresentation,
  ) => {
    if (dailyBriefingNotice !== null) return;
    resetInsightAgent();
    setInsightProposal({ proposal, ...pres });
  }, [dailyBriefingNotice, resetInsightAgent]);

  const handleInsightConfirm = useCallback(async () => {
    if (dailyBriefingNotice !== null || !insightProposal || !user?.uid) return;
    await runInsightAction(insightProposal.proposal, {
      intent: 'create_budget_proposal',
      question: insightProposal.question,
    });
  }, [dailyBriefingNotice, insightProposal, user?.uid, runInsightAction]);

  // H0.1 · Privacidade fail-closed: a Home continua sendo a Home, mas nenhum
  // widget com montante, série, dica ou rótulo acessível é montado. Mascarar
  // widget a widget deixava valores no DOM; a versão mascarada rica virá do
  // HomeViewModel único do P14 (máscara num lugar só). Fica depois de todos os
  // hooks para não mudar a ordem deles entre renders.
  if (isPrivacyMode) return <PrivateMoneyWorkspace title="Hoje" />;

  return (
    <motion.div
      variants={containerVariants}
      initial={false}
      animate="visible"
      className="w-full min-w-0 py-2 md:py-4 lg:pb-20 space-y-4 md:space-y-6"
    >
      {/* ════════════════════════════════════════════════════════
          RESUMO — a ordem dos apps de referência, sem projeção inventada:
          quanto tenho → o que pede ação → quanto posso gastar → como o mês
          anda → o que vence → o que aconteceu por último
          ════════════════════════════════════════════════════════ */}

      {viewingOtherMonth && (view === 'resumo' || view === 'saude') && (
        <motion.div variants={itemVariants}>
          <div role="note" aria-label="Período dos cards" className="flex flex-col gap-2 rounded-xl border border-quantum-border bg-quantum-card px-5 py-3 text-sm text-quantum-fgMuted sm:flex-row sm:items-center sm:justify-between">
            <p>
              O resumo e a saúde financeira mostram <span className="font-semibold text-quantum-fg">{periodLabel}</span>.
              {' '}Saldo em Caixa, alertas, "Posso gastar hoje?" e os próximos 7 dias mostram hoje, {todayShortLabel}.
            </p>
            <button
              type="button"
              className="btn-quantum-secondary shrink-0"
              onClick={() => { setCurrentYear(today.getFullYear()); setCurrentMonth(today.getMonth() + 1); }}
            >
              Ver o mês atual
            </button>
          </div>
        </motion.div>
      )}

      {view === 'resumo' && (<>
      {/* 1. Hero — saldo, resumo do mês e saúde numa linha + CTA principal */}
      <DashboardHero
        saldo={saldo}
        receitas={receitas}
        despesas={despesas}
        monthlyTotalsStatus={monthlyTotalsStatus}
        investido={historyReady ? investidoMes : 0}
        incomeDelta={incomeDelta}
        balanceNotice={heroBalanceNotice}
        historyReady={historyReady}
        score={hasFinancialData && heroDiagnosisReady ? canonicalScore : null}
        scoreLoading={financialDataStatus === 'loading' || historyCoverage === 'loading'}
        scoreUnavailable={hasFinancialData && !heroDiagnosisReady}
        color={color}
        status={status}
        rec={rec}
        glowColor={glowColor}
        badgeColor={badgeColor}
        StatusIcon={StatusIcon}
        txSet={txSet}
        onNewTransaction={() => setIsFormOpen(true)}
        periodLabel={periodLabel}
        otherMonth={viewingOtherMonth}
        accountCount={accounts.length}
        onOpenAccounts={() => setCurrentPage('accounts')}
        onOpenHealth={() => setCurrentPage('hoje-saude')}
      />

      {/* 2. Alertas acionáveis, depois do saldo; uma linha quando está tudo certo */}
      <motion.div variants={itemVariants}>
        <CentroComandoWidget
          budgetAlerts={budgetAlerts}
          budgetCoverageNotice={budgetCoverageNotice}
          recurringTasks={recurringTasks}
          recurringStatus={recurringStatus}
          cards={creditCards}
          cardsStatus={creditCardScheduleStatus}
          invoiceHistoryReady={historyReady}
          cardsWithUnconfirmedPayment={cardsWithUnconfirmedPayment}
          loading={budgetsLoading}
          otherWarning={foldWarning}
        />
      </motion.div>

      {DATA_BACKEND === 'supabase' && user?.uid && (
        <OverdueBillsNotice uid={user.uid} onOpen={() => setCurrentPage('contas-a-pagar')} />
      )}

      {/* Extrato atrasado: conta ou cartão há mais de 7 dias sem lançamento novo */}
      <StaleStatementsNotice
        transactions={allTransactions}
        sources={statementSources}
        todayISO={todayISO}
        ready={historyReady}
        importAction={onBatchImport && user?.uid ? (
          <Suspense fallback={null}>
            <ImportButton
              uid={user.uid}
              existingTransactions={allTransactions}
              {...(userRules ? { userRules } : {})}
              onImportTransactions={onBatchImport}
              showLabel
            />
          </Suspense>
        ) : undefined}
      />

      {/* Modo crise — condicional, substitui/complementa SpendingPower em danger */}
      {hasFinancialData && spendingPowerNotice === null && spendingPower.zone === 'danger' && (
        <motion.div variants={itemVariants}>
          <CrisisModeCard
            availableCents={spendingPower.availableCents}
            onNavigate={setCurrentPage}
          />
        </motion.div>
      )}

      <motion.div variants={itemVariants} className="grid grid-cols-1 gap-4 empty:hidden xl:grid-cols-12">
        {hasFinancialData && (
          <section aria-label="Posso gastar hoje?" className="min-w-0 xl:col-span-5">
            {spendingPowerNotice === null ? (
              <SpendingPowerBadge power={spendingPower} remainingDays={remainingDays} onOpenSource={setCurrentPage} onOpenForecast={() => setCurrentPage('gemelo')} />
            ) : (
              <div className="h-full rounded-xl border border-quantum-border bg-quantum-card p-4">
                <h2 className="text-sm font-semibold text-quantum-fg">Posso gastar hoje?</h2>
                <p role="status" className="mt-2 text-sm text-quantum-fgMuted">{spendingPowerNotice}</p>
              </div>
            )}
          </section>
        )}
        {spendingPace && (
          <div className="min-w-0 xl:col-span-7">
            <SpendingPaceCard pace={spendingPace} month={currentMonth} onOpenDetails={() => setCurrentPage('reports')} />
          </div>
        )}
        <UpcomingEventsStrip
          onOpenSource={setCurrentPage}
          limit={3}
          onSeeAll={() => setCurrentPage('calendar')}
          payrollPayments={payrollPayments}
          className="min-w-0 xl:col-span-5"
          recurringEventsStatus={recurringStatus}
          cardEventsStatus={creditCardScheduleStatus !== 'ready' ? creditCardScheduleStatus
            : historyReady ? 'ready' : 'dates-only'}
          recurringTasks={recurringTasks}
          creditCards={creditCards}
          cardsWithUnconfirmedPayment={cardsWithUnconfirmedPayment}
          transactions={txSet}
          currentMonth={currentMonth}
          currentYear={currentYear}
        />
        {recentReady && (
          <div className="min-w-0 empty:hidden xl:col-span-7">
            <RecentTransactionsCard transactions={txSet} today={todayISO} onOpen={handleEditTx} onSeeAll={() => setCurrentPage('history')} />
          </div>
        )}
      </motion.div>

      </>)}

      {view === 'metas' && (
      <DashboardSection title="Insights & Metas" icon={Target}>
        <div className="space-y-6 pt-2">
          <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>

            {/* Briefing diário — top 3 insights determinísticos */}
            <motion.div variants={itemVariants}>
              {dailyBriefingNotice === null ? (
                <DailyBriefingCard
                  transactions={txSet}
                  accounts={accounts}
                  cardOpenInvoicesCents={totalFaturaCents}
                  currentMonth={todayYYYYMM}
                  budgets={budgets}
                  forecastStatus={recurringStatus}
                  pendingRecurringIncomeCents={pendingIncomeCents}
                  onNavigate={setCurrentPage}
                  onPropose={handleInsightPropose}
                />
              ) : (
                <p role="status" className="text-sm text-quantum-fgMuted">{dailyBriefingNotice}</p>
              )}
            </motion.div>

            {/* Metas de poupança */}
            <motion.div variants={itemVariants}>
              <GoalsPanel
                uid={user?.uid ?? ''}
                {...(metrics ? { ativosCents: metrics.ativosCents } : {})}
                {...(metrics?.custoEssencialMensal && metrics.custoEssencialMensal > 0
                  ? { monthlyExpensesCents: toCentavos(metrics.custoEssencialMensal) as Centavos }
                  : {})}
              />
            </motion.div>

            {/* Ação de 1 Toque — recorrentes a vencer */}
            <motion.div variants={itemVariants}>
              <OneTouchActionsCard uid={user?.uid ?? ''} recurringTasks={recurringTasks} />
            </motion.div>

            {/* Desafio de economia — uma meta também, por isso mora aqui */}
            <motion.div variants={itemVariants}>
              {historyReady ? (
                <EconomyChallengeWidget
                  categories={categories}
                  uid={user?.uid ?? ''}
                  transactions={allTransactions}
                  loading={loading}
                />
              ) : (
                <section aria-label="Desafio de Economia" className="bg-quantum-card border border-quantum-border rounded-xl p-4">
                  <h3 className="text-sm font-semibold text-quantum-fg">Desafio de Economia</h3>
                  <p role="status" className="mt-2 text-sm text-quantum-fgMuted">{challengeCoverageNotice}</p>
                </section>
              )}
            </motion.div>

          </Suspense>
        </div>
      </DashboardSection>
      )}

      {view === 'saude' && (
      <DashboardSection title="Saúde Financeira" icon={Activity}>
        <div className="space-y-6 pt-2">
        <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>

      {financialDataStatus === 'empty' && (
        <motion.div variants={itemVariants}>
          <div role="status" className="rounded-xl border border-quantum-border bg-quantum-card p-4 text-center">
            <p className="text-sm font-semibold text-quantum-fg">Sem dados ainda</p>
            <p className="text-xs text-quantum-fgMuted mt-1">
              Registre ou importe suas transações para ver sua saúde financeira.
            </p>
          </div>
        </motion.div>
      )}

      {healthCoverageNotice && (
        <p role="status" className="text-sm text-quantum-fgMuted">{healthCoverageNotice}</p>
      )}
      {!healthCoverageNotice && (
        <>
        {/* Um cartão só para o score: antes a mesma leitura aparecia em quatro. */}
        {hasFinancialData && (
          <motion.div variants={itemVariants}>
            <FinancialHealthScore
              metrics={metrics}
              loading={loadingMetrics}
              history={scoreHistory}
              selectedMonth={currentYYYYMM}
              savingsGoal={{ percent: metaEcon, progress: goalProgress }}
            />
          </motion.div>
        )}

        {/* Patrimônio líquido — ativos vs passivos */}
        <motion.div variants={itemVariants}>
          <PatrimonioHeroCard metrics={metrics} loading={loadingMetrics} />
        </motion.div>
        </>
      )}

      {(copilotInsights.length > 0 || copilotCoverageNotice) && (
        <motion.div variants={itemVariants}>
          <QuantumCopilotCards insights={copilotInsights} coverageNotice={copilotCoverageNotice} />
        </motion.div>
      )}

      <motion.div variants={itemVariants}>
        <AnomalyAlerts transactions={allTransactions} />
      </motion.div>

      {hasFinancialData && briefingAllowed && historyCoverage !== 'loading' && historyCoverage !== 'complete' && (
        <p role="status" className="text-sm text-quantum-fgMuted">
          {historyCoverage === 'partial'
            ? 'Briefing IA pausado. Carregue os lançamentos restantes em Movimentações.'
            : historyCoverage === 'filtered'
              ? 'Briefing IA pausado. Remova os filtros em Movimentações.'
              : 'Briefing IA pausado. O histórico está indisponível.'}
        </p>
      )}

      {hasFinancialData && briefingAllowed && historyCoverage === 'complete' && (
      <motion.div variants={itemVariants}>
        {briefingNeedsCommitments && cashForecastBalanceReady && (
          <p role="status" className="mb-2 text-sm text-quantum-fgMuted">
            {spendingCommitmentsStatus === 'loading'
              ? 'Projeção do Briefing IA pausada enquanto faturas e recorrências carregam.'
              : briefingHasUnconfirmedInvoice
                ? 'Projeção do Briefing IA pausada. Confira a data de pagamento da fatura.'
                : 'Projeção do Briefing IA pausada. Faturas ou recorrências não confirmadas.'}
          </p>
        )}
        {/* Não reaproveitar texto de uma projeção anterior no resumo só de histórico. */}
        <ProactiveBriefing
          key={`${user?.uid ?? ''}:${timeRange}:${briefingForecastAvailable ? 'com-projecao' : 'so-historico'}`}
          uid={user?.uid ?? ''}
          kpis={kpis}
          categoryData={dashCategoryData}
          timeRange={timeRange}
          dataLoading={dashLoading}
          budgets={budgetInsights}
          {...(briefingForecastAvailable ? {
            forecast,
            monteCarloData: {
              survivalRate:    forecast.survivalRate,
              ruinProbability: forecast.ruinProbability,
              riskLevel:       forecast.riskLevel,
              insight:         forecast.insight,
              mcLoading:       forecast.mcLoading,
               mcError:         forecast.mcError,
            },
          } : {})}
        />
      </motion.div>
      )}

        </Suspense>
        </div>
      </DashboardSection>
      )}

      {view === 'projecoes' && (
      <DashboardSection title="Análises & Projeções" icon={Landmark}>
        <div className="space-y-6 pt-2">
        <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>

      <div role="group" aria-label="O que mostrar" className="grid grid-cols-2 gap-1.5 rounded-xl border border-quantum-border bg-quantum-card/50 p-1.5 sm:max-w-md">
        {([['previsao', 'Previsão'], ['evolucao', 'Evolução']] as const).map(([value, label]) => (
          <button
            type="button"
            key={value}
            onClick={() => setProjectionPart(value)}
            aria-pressed={projectionPart === value}
            className={`min-h-11 rounded-lg border px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
              projectionPart === value
                ? 'border-quantum-accent/60 bg-quantum-accent/10 text-quantum-fg'
                : 'border-transparent text-quantum-fgMuted hover:text-quantum-fg'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Cartões e gráficos dependem dos lançamentos locais, não dos totais do servidor. */}
      {historyCoverage !== 'complete' && (
        <div className="space-y-2">
          <p role="status" className="text-sm text-quantum-fgMuted">
            {historyCoverage === 'loading' ? 'Carregando histórico para os indicadores e gráficos…'
              : historyCoverage === 'filtered' ? 'Indicadores e gráficos pausados. Remova os filtros em Movimentações.'
              : historyCoverage === 'partial' ? 'Indicadores e gráficos pausados. Ainda faltam lançamentos no histórico.'
              : 'Indicadores e gráficos indisponíveis. O histórico não pôde ser carregado.'}
          </p>
          {historyCoverage === 'partial' && onLoadMoreHistory && (
            <button type="button" className="btn-quantum-secondary" onClick={() => void onLoadMoreHistory()} disabled={historyLoadingMore}>
              {historyLoadingMore ? 'Carregando lançamentos…' : 'Carregar mais lançamentos'}
            </button>
          )}
        </div>
      )}

      {projectionPart === 'previsao' && (<>
      {/* ── PROJEÇÃO QUÂNTICA ─────────────────────────────────── */}
      <motion.div variants={itemVariants} className="grid grid-cols-1 gap-6">
        <section aria-label="Projeção de Fluxo de Caixa" className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <Landmark className="w-5 h-5 text-quantum-accent" />
            <h2 className="text-sm font-semibold text-quantum-fg">Projeção de Fluxo de Caixa</h2>
            <span title="Estimativa baseada no saldo de referência e no histórico de lançamentos."><Info className="w-4 h-4 text-quantum-fgMuted cursor-help" /></span>
          </div>
          {cashForecastNotice ? (
            <p role="status" className="text-sm text-quantum-fgMuted">{cashForecastNotice}</p>
          ) : (
            <div className="bg-quantum-card rounded-xl p-4 border border-quantum-border min-h-[320px]">
              <ForecastWidget transactions={txSet} currentBalance={saldo} />
            </div>
          )}
          <button type="button" className={PAGE_LINK} onClick={() => setCurrentPage('timeline')}>
            Ver 90 dias, com cenários
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </button>
        </section>
      </motion.div>

      <motion.div variants={itemVariants}>
        <WeeklyCashflowWidget
          weeks={cashflowWeeks}
          futureEvents={futureEvents}
          historyNotice={weeklyHistoryNotice}
          recurringNotice={weeklyRecurringNotice}
        />
      </motion.div>

      <section aria-label="Orçamentos do mês">
        {budgetCoverageNotice === null ? (
          <button type="button" className={PAGE_LINK} onClick={() => setCurrentPage('planning')}>
            <span className="min-w-0 text-left">
              Orçamentos do mês
              <span className="block text-xs font-normal text-quantum-fgMuted">
                {budgetsLoading ? 'Carregando orçamentos…'
                  : monthBudgetCount === 0 ? 'Nenhum orçamento criado'
                  : `${monthBudgetCount} ${monthBudgetCount === 1 ? 'categoria' : 'categorias'} · ${monthBudgetAlertCount === 0 ? 'nenhuma em atenção' : `${monthBudgetAlertCount} em atenção`}`}
              </span>
            </span>
            <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
          </button>
        ) : (
          <p role="status" className="text-sm text-quantum-fgMuted">{budgetCoverageNotice}</p>
        )}
      </section>
      </>)}

      {projectionPart === 'evolucao' && (<>
      {historyCoverage === 'complete' && (
        <>
          <motion.div variants={itemVariants}>
            <KPICards
              transactions={transactions}
              currentPeriod={currentYYYYMM === todayYYYYMM}
              pendingIncomeCents={currentYYYYMM === todayYYYYMM ? pendingIncomeCents : undefined}
            />
          </motion.div>
          <motion.div variants={itemVariants} className="space-y-4">
            <div className="grid grid-cols-4 items-center gap-2 sm:flex" role="group" aria-label="Período dos gráficos">
              <span className="hidden text-xs font-semibold text-quantum-fgMuted mr-1 sm:inline">Período:</span>
              {TIME_RANGE_LABELS.map(({ value, label }) => (
                <button
                  type="button"
                  key={value}
                  onClick={() => setTimeRange(value)}
                  aria-pressed={timeRange === value}
                  className={`min-h-11 px-1 py-1.5 sm:px-4 rounded-xl text-xs font-semibold transition-colors border ${
                    timeRange === value
                      ? 'bg-quantum-accent/20 text-quantum-accent border-quantum-accent/40'
                      : 'bg-quantum-card text-quantum-fgMuted border-quantum-border hover:border-quantum-accent/30 hover:text-quantum-fg'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            <WealthKPIs kpis={kpis} loading={dashLoading} />
            <DashboardCharts timelineData={timelineData} categoryData={dashCategoryData} />
          </motion.div>
        </>
      )}

      {/* ── MAPA DE CALOR ─────────────────────────────────────── */}
      <motion.div variants={itemVariants}>
        <SurvivalHeatmap transactions={transactions} currentMonth={currentMonth} currentYear={currentYear} />
      </motion.div>

      </>)}

        </Suspense>
        </div>
      </DashboardSection>
      )}

      {/* ── CONFIRMAÇÃO DE ORÇAMENTO VIA INSIGHT ─────────────── */}
      {dailyBriefingNotice === null && insightProposal && (
        <ActionConfirmationSheet
          open={!!insightProposal}
          onClose={() => { setInsightProposal(null); resetInsightAgent(); }}
          onConfirm={handleInsightConfirm}
          title={insightProposal.title}
          question={insightProposal.question}
          rows={insightProposal.rows}
          status={insightAgentStatus}
          error={insightAgentError}
          confirmLabel="Definir orçamento"
          successMessage="Orçamento criado com sucesso."
        />
      )}

      <style>{`
        @keyframes slowRotate { 0% { transform: translate(-30%, -30%) rotate(0deg); } 100% { transform: translate(-30%, -30%) rotate(360deg); } }
        .animate-slow-rotate { animation: slowRotate 20s infinite linear; }
      `}</style>
    </motion.div>
  );
}
