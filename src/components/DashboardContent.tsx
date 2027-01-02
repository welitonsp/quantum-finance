import { debtSchedule } from '../features/bills/monthlyDebt';
import { useMemo, useCallback, useEffect, useState, lazy, Suspense, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  CheckCircle2, Activity, Target,
} from 'lucide-react';

import { useNavigation } from '../contexts/NavigationContext';
import { useDashboardData } from '../hooks/useFinancialData';
import OneTouchActionsCard from './OneTouchActionsCard';
import {
  calcStatus,
  calculateBudgetAlerts,
  resolveSavingsGoalPercent,
} from '../utils/dashboardUtils';
import { useForecast } from '../hooks/useForecast';
import { useBudgets } from '../hooks/useBudgets';
import { pendingRecurringIncomeCents } from '../lib/recurringIncome';
import type { Transaction, ModuleBalances, CategoryDataPoint, Account, RecurringTask } from '../shared/types/transaction';
import { fromCentavos, toCentavos, type Centavos } from '../shared/types/money';
import { computeCashflowTimeline, firstNegativeDate } from '../lib/cashflowTimeline';
import { registeredBillPayments } from '../features/recurring/detectedBills';
import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { getTransactionAbsCentavos, isExpense, isIncome, isInvestmentMovement } from '../utils/transactionUtils';
import { useFinancialMetrics } from '../hooks/useFinancialMetrics';
import type { CreditCardWithMetrics } from '../shared/types/transaction';
import { useQuantumCopilot } from '../hooks/useQuantumCopilot';
import { useScoreHistory } from '../hooks/useScoreHistory';
import { computeHealthScore, heroStatusFromScore } from '../lib/healthScore';
import { useWeeklyCashflow } from '../hooks/useWeeklyCashflow';
import CentroComandoWidget from './CentroComandoWidget';
import { cardsWithUnconfirmedInvoicePayments, hasUnconfirmedCurrentInvoiceTotal, projectCardInvoices } from '../lib/cardProjection';
import { todayLocalISO } from '../shared/lib/txDate';
import { DashboardSection, Spinner } from '../shared/components/ui';
import type { UserCategory } from '../shared/schemas/categorySchemas';
import { DashboardHero } from './dashboard/DashboardHero';
import { onlyReserveAccounts, reserveCents, useSpendingPower, type SpendingPower, type BillsRead } from '../hooks/useSpendingPower';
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
import { HomeBills } from '../features/bills/HomeBills';
import type { UseBills } from '../features/bills/useBills';
import type { DebtSources } from '../features/bills/useMonthlyDebts';
import { MonthCloseNotice } from '../features/home/MonthCloseNotice';
import { StaleStatementsNotice } from '../features/home/StaleStatementsNotice';
import type { StatementSource } from '../features/home/model/staleStatements';
import type { UserCategoryRule } from '../hooks/useCategoryRules';
import { DashboardHealth } from './dashboard/DashboardHealth';
import { DashboardProjections, type ProjectionPart } from './dashboard/DashboardProjections';
import { itemVariants } from './dashboard/motionVariants';
import {
  budgetCoverageNoticeFor, cashForecastNoticeFor, challengeCoverageNoticeFor, copilotCoverageNoticeFor, dailyBriefingNoticeFor,
  healthCoverageNoticeFor, spendingPowerNoticeFor, weeklyHistoryNoticeFor, weeklyRecurringNoticeFor,
  type HistoryCoverage, type SourceStatus,
} from './dashboard/dashboardNotices';
import { CrisisModeCard } from './dashboard/CrisisModeCard';
// EconomyChallengeWidget/GoalsPanel — code-split via lazy (reduz o bundle eager do
// dashboard, mesmo padrão dos widgets analíticos acima; P2 hardening — listeners).
const EconomyChallengeWidget = lazy(() => import('./EconomyChallengeWidget'));
const GoalsPanel = lazy(() => import('./GoalsPanel'));
const ImportButton = lazy(() => import('../features/transactions/ImportButton'));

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
  /** Faturas a pagar mais as parcelas já compradas das próximas: passivo do patrimônio. */
  cardOwedCents?: Centavos;
  /** Saldo restante das dívidas ativas (módulo Dívidas), em centavos. */
  debtsRemainingCents?: Centavos;
  assetsCents?: Centavos;
  /** true quando o saldo é o de caixa de hoje (cash_position); a fatura aberta ainda vai sair dele. */
  saldoIsCash?: boolean;
  cashForecastBalanceReady?: boolean;
  spendingCommitmentsStatus?: SourceStatus;
  creditCardScheduleStatus?: SourceStatus;
  recurringStatus?: SourceStatus;
  healthDebtStatus?: SourceStatus;
  monthlyTotalsStatus?: 'partial' | 'unavailable' | undefined;
  briefingAllowed?: boolean;
  historyCoverage?: HistoryCoverage;
  historyLoadingMore?: boolean;
  onLoadMoreHistory?: () => Promise<void>;
  /** Importa o extrato (mesmo fluxo de Movimentações); liga o botão do aviso de extrato atrasado. */
  onBatchImport?: ComponentProps<typeof ImportButton>['onImportTransactions'];
  userRules?: UserCategoryRule[];
  /** Contas, dívidas e cartões para o total que a pessoa já deve no mês. */
  debtSources?: DebtSources;
  billsState?: UseBills;
  /** A mesma estimativa que o App fornece ao chat local. */
  sharedSpendingPower?: SpendingPower;
  /** Abre Contas a pagar já na parte Mês a mês. */
  onOpenMonthlyDebt?: () => void;
}

const PERIOD_FORMATTER = new Intl.DateTimeFormat('pt-BR', { month: 'long', year: 'numeric' });
const TODAY_FORMATTER = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' });

const containerVariants = {
  hidden:  { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.15, delayChildren: 0.1 } },
};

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
  cardOwedCents = totalFaturaCents,
  debtsRemainingCents,
  assetsCents,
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
  debtSources,
  billsState,
  sharedSpendingPower,
  onOpenMonthlyDebt,
}: Props) {
  const { currentMonth, currentYear, setCurrentPage, setCurrentMonth, setCurrentYear } = useNavigation();
  const payrollPayments = usePayrollPayments(user?.uid ?? '', recurringTasks, view === 'resumo');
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
  const cashForecastNotice = cashForecastNoticeFor(historyCoverage, { hasRows: txSet.length > 0, balanceReady: cashForecastBalanceReady });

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
  const todayYYYYMM = todayISO.slice(0, 7);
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
      const events = (metrics: typeof confirmed | typeof card.metrics) =>
        JSON.stringify(buildForecastEvents([], [{ metrics }], referenceDay));
      return events(card.metrics) !== events(confirmed);
    });
  }, [briefingAllowed, saldoIsCash, cashForecastBalanceReady, spendingCommitmentsStatus, cardsWithUnconfirmedPayment,
    creditCards, todayISO, txSet]);

  // Saldo de caixa: salário, recorrentes e faturas entram no Monte Carlo no dia
  // em que acontecem (em vez de diluídos na média diária).
  const debtEvents = useMemo(() => {
    if (!billsState) return [];
    if (billsState.failed || billsState.loading || debtSources?.status !== 'ready') return null;
    return debtSchedule(todayISO, billsState.bills, debtSources.debts, txSet, recurringTasks, 30);
  }, [todayISO, billsState, debtSources, txSet, recurringTasks]);
  const briefingNeedsCommitments = saldoIsCash && (spendingCommitmentsStatus !== 'ready'
    || briefingHasUnconfirmedInvoice || !debtEvents);
  const forecastEvents = useMemo(() => {
    if (!saldoIsCash || briefingNeedsCommitments || !debtEvents) return undefined;
    const events = buildForecastEvents(recurringTasks, creditCards, new Date(`${todayISO}T12:00:00`));
    for (const part of debtEvents) {
      const day = (Date.parse(part.dueDate) - Date.parse(todayISO)) / 86_400_000;
      if (day >= 0 && day < 30) events.push({ day, amount: -fromCentavos(part.cents) });
    }
    return events.sort((a, b) => a.day - b.day);
  }, [saldoIsCash, briefingNeedsCommitments, debtEvents, recurringTasks, creditCards, todayISO]);

  // No saldo de caixa, omitir compromissos não confirmados não equivale a zero.
  const briefingForecastAvailable = historyCoverage === 'complete' && cashForecastBalanceReady && !briefingNeedsCommitments;
  const isRegisteredBill = useMemo(() => {
    const registered = registeredBillPayments(txSet, recurringTasks, todayISO);
    const linked = new Set(debtEvents?.flatMap(part => part.paymentTransactionIds));
    return (tx: Transaction) => linked.has(tx.id) || registered(tx);
  }, [txSet, recurringTasks, todayISO, debtEvents]);
  // Mesma conta da Linha do Tempo, para as duas telas mostrarem o mesmo saldo em 30 dias.
  const cashTimeline = useMemo(() => cashForecastNotice !== null || !Number.isFinite(saldo) ? [] : computeCashflowTimeline({
    currentBalanceCents: toCentavos(saldo),
    transactions: txSet,
    recurringTasks,
    today: todayISO,
    historyComplete: historyReady,
    daysAhead: 30, debtEvents: debtEvents ?? undefined,
    ...(forecastEvents ? { cards: creditCards } : {}),
  }), [cashForecastNotice, saldo, txSet, recurringTasks, todayISO, historyReady, forecastEvents, creditCards, debtEvents]);
  const forecast = useForecast(txSet, saldo, cashTimeline, forecastEvents, briefingAllowed && briefingForecastAvailable, isRegisteredBill);

  // Budget insights — lifted here so ProactiveBriefing and BudgetWidget share one subscription
  const { budgets, insights: budgetInsights, loading: budgetsLoading, coverage: budgetCoverage } = useBudgets(user?.uid ?? '', txSet, { historyComplete: historyReady, includeInsights: view === 'saude' });
  const dailyBriefingNotice = dailyBriefingNoticeFor(historyCoverage);
  const budgetCoverageNotice = budgetCoverageNoticeFor(historyCoverage)
    ?? (budgetsLoading || budgetCoverage === 'loading' ? 'Carregando orçamentos para os alertas…'
      : budgetCoverage === 'unavailable' ? 'Não foi possível confirmar os orçamentos.' : null);
  const budgetAlerts = useMemo(
    () => budgetCoverageNotice === null && !budgetsLoading
      ? calculateBudgetAlerts(budgets.filter(b => b.month === todayYYYYMM), txSet) : [],
    [budgets, txSet, budgetCoverageNotice, budgetsLoading, todayYYYYMM],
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
  // QF-06: cada card diz a que período se refere. Saldo, alertas, "Posso gastar
  // hoje?" e os próximos 7 dias são sempre de hoje; o resumo e o score seguem o mês do topo.
  const monthBudgetCount = budgets.filter(b => b.month === todayYYYYMM).length;
  const monthBudgetAlertCount = budgetAlerts.length;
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

  const baseSpendingPowerNotice = spendingPowerNoticeFor(historyCoverage, {
    balanceReady: cashForecastBalanceReady,
    commitments: spendingCommitmentsStatus,
    balanceIsCash: saldoIsCash,
    invoiceUnconfirmed: currentInvoiceTotalUnconfirmed,
    onlyReserve: onlyReserveAccounts(accounts),
  });
  const localBillsRead = useMemo<BillsRead | undefined>(() => !billsState ? undefined : ({
    status: billsState.failed || debtSources?.status === 'unavailable' ? 'unavailable'
      : billsState.loading || debtSources?.status !== 'ready' ? 'loading' : 'ready',
    bills: billsState.bills, today: todayISO,
  }), [billsState, debtSources?.status, todayISO]);
  const spendingPower = useSpendingPower({
    saldo,
    recurringTasks,
    cardInvoiceCents: totalFaturaCents,
    currentYYYYMM: todayYYYYMM,
    subtractCardInvoice: saldoIsCash,
    reservedCents: saldoIsCash ? reserveCents(accounts) : 0 as Centavos,
    ...(localBillsRead ? { billsRead: localBillsRead } : {}),
  }, sharedSpendingPower);
  // Preserve o aviso da fonte primária indisponível antes das ocorrências de contas.
  const spendingPowerNotice = baseSpendingPowerNotice ?? (spendingPower.commitmentsIssue === 'review'
    ? 'Confira as contas e parcelas sem pagamento confirmado em Contas a pagar antes de calcular a margem.'
    : spendingPower.commitmentsIssue === 'unavailable'
      ? 'Não foi possível conferir as contas e parcelas. A estimativa está pausada.'
      : spendingPower.commitmentsIssue === 'loading'
        ? 'Carregando contas e parcelas para confirmar a estimativa…'
        : null);

  const { metrics, loadingMetrics } = useFinancialMetrics(
    user?.uid ?? '',
    allTransactions,
    accounts,
    currentMonth,
    currentYear,
    cardOwedCents,
    debtsRemainingCents,
    assetsCents,
    categories,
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
  // A série começa amanhã. Pendências de hoje ou anteriores exigem conferência.
  const lastDayISO = `${todayYYYYMM}-${String(daysInMonth).padStart(2, '0')}`;
  const missingDatedCommitment = debtEvents === null || billsState?.bills.some(b =>
    b.status !== 'paga' && b.dueDate <= lastDayISO
    && (b.dueDate <= todayISO || b.status === 'a_conferir'));
  // Receita vencida ainda não registrada também fica fora da série (inicia amanhã).
  const missingDatedIncome = recurringTasks.some(task => {
    if (task.active === false || !isIncome(task.type ?? '') || occurrenceRegistered(task, todayYYYYMM)) return false;
    if (task.frequency === 'anual' && (task.dueMonth ?? 1) !== today.getMonth() + 1) return false;
    const due = scheduledDueDate(new Date(today.getFullYear(), today.getMonth(), 1), task);
    return due !== null && todayLocalISO(due) <= todayISO;
  });
  const riskSeriesReady = !!billsState && !billsState.failed && !billsState.loading
    && debtSources?.status === 'ready' && spendingPowerNotice === null
    && saldoIsCash && cashForecastBalanceReady && cashForecastNotice === null
    && creditCardScheduleStatus === 'ready' && cardsWithUnconfirmedPayment.size === 0
    && !missingDatedCommitment && !missingDatedIncome;
  const closingCents = riskSeriesReady
    ? (todayISO === lastDayISO ? toCentavos(saldo) : cashTimeline.find(p => p.date === lastDayISO)?.balanceCents ?? null)
    : null;
  const riskDate = billsState && saldoIsCash && cashForecastBalanceReady && Number.isFinite(saldo) && saldo < 0
    ? todayISO
    : riskSeriesReady && closingCents !== null
      ? firstNegativeDate(cashTimeline.filter(p => p.date <= lastDayISO))
      : null;
  const riskBalance = riskDate === todayISO ? toCentavos(saldo) : cashTimeline.find(p => p.date === riskDate)?.balanceCents;
  const cashRisk = riskDate ? { date: riskDate, shortfall: typeof riskBalance === 'number' && riskBalance < 0 ? -riskBalance : 0, closesPositive: closingCents !== null && closingCents > 0 } : undefined;
  const riskCoverageWarning = billsState && hasFinancialData
    ? billsState.failed || debtSources?.status === 'unavailable'
      ? 'Projeção pausada: contas e parcelas não confirmadas.'
      : billsState.loading || debtSources?.status !== 'ready'
        ? 'Projeção pausada enquanto contas e parcelas carregam.'
        : (missingDatedCommitment || spendingPower.commitmentsIssue === 'review') && missingDatedIncome
          ? 'Data de risco pausada: há compromissos ainda não incorporados à projeção e receita recorrente vencida sem registro.'
          : missingDatedCommitment || spendingPower.commitmentsIssue === 'review'
            ? 'Data de risco pausada: há compromissos ainda não incorporados à projeção.'
            : missingDatedIncome
              ? 'Data de risco pausada: há receita recorrente vencida sem registro.' : null
    : null;
  const billWarning = billsState
    ? billsState.failed || billsState.loading
      ? 'A situação atual das contas precisa ser confirmada.'
      : billsState.bills.some(b => b.status === 'atrasada')
        ? 'Há contas atrasadas. Confira Contas a pagar.'
        : billsState.bills.some(b => b.status === 'a_conferir' && b.dueDate <= todayISO)
          ? 'Há vencimentos sem pagamento confirmado. Confira Contas a pagar.'
          : null
    : null;
  const primaryWarning: string | null = billWarning
    ?? (billsState && hasFinancialData && spendingPowerNotice ? spendingPowerNotice : null)
    ?? (spendingPowerShown && spendingPower.availableCents === 0
      ? 'Os compromissos considerados consomem todo o saldo. Veja "Posso gastar hoje?".'
      : spendingPowerShown && spendingPower.zone === 'danger'
        ? `O saldo ${spendingPower.reservedCents ? 'da conta corrente' : 'de hoje'} não cobre os compromissos considerados. Veja "Posso gastar hoje?".`
      : spendingPowerShown && spendingPower.zone === 'caution'
        ? 'Sobra pouco do saldo depois das faturas e despesas fixas. Veja "Posso gastar hoje?".'
        : !viewingOtherMonth && heroScoreShown && !monthlyTotalsStatus && despesas > receitas
          ? 'Neste mês saiu mais dinheiro do que entrou. Veja o resumo do mês.'
          : !viewingOtherMonth && heroScoreShown && (status === 'ATENÇÃO' || status === 'CRÍTICO')
            ? 'A saúde financeira do mês pede atenção.'
            : null);
  const foldWarning = [primaryWarning, riskCoverageWarning].filter(Boolean).join(' ') || null;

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
  const dashboard = useDashboardData(allTransactions, loading, categories);
  const { kpis, categoryData: dashCategoryData, timeRange, loading: dashLoading } = dashboard;

  const healthCoverageNotice = healthCoverageNoticeFor(historyCoverage, {
    balanceReady: heroBalanceReady,
    monthlyTotalsConfirmed: !monthlyTotalsStatus,
    debts: healthDebtStatus,
    commitments: spendingCommitmentsStatus,
    invoiceUnconfirmed: currentInvoiceTotalUnconfirmed,
  });
  // O hook grava sob a chave do mês atual. Nunca envie métricas de outro mês
  // nem números calculados durante carregamento/falha das fontes.
  const currentScoreMetrics = heroDiagnosisReady && currentYYYYMM === todayYYYYMM ? metrics : null;
  const { history: scoreHistory } = useScoreHistory(user?.uid ?? '', currentScoreMetrics);

  const copilotCoverageNotice = copilotCoverageNoticeFor(historyCoverage, { balanceReady: heroBalanceReady, recurring: recurringStatus });
  const { insights: copilotInsights } = useQuantumCopilot({
    uid: user?.uid ?? '',
    transactions: allTransactions,
    recurringTasks,
    balance: heroBalanceReady ? saldo : null,
    timeRange,
    historyReady,
    recurringReady: recurringStatus === 'ready',
  });

  const challengeCoverageNotice = challengeCoverageNoticeFor(historyCoverage);
  const weeklyHistoryNotice = weeklyHistoryNoticeFor(historyCoverage);
  const weeklyRecurringNotice = weeklyRecurringNoticeFor(recurringStatus);
  const { weeks: cashflowWeeks, futureEvents } = useWeeklyCashflow(allTransactions, recurringTasks);

  // ── Insight → ActionProposal (create_budget via DailyBriefingCard) ───────────
  const [projectionPart, setProjectionPart] = useState<ProjectionPart>('previsao');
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
          todayISO={todayISO}
          {...(cashRisk ? { cashRisk } : {})}
          budgetCoverageNotice={budgetCoverageNotice}
          recurringTasks={recurringTasks}
          recurringStatus={recurringStatus}
          cards={creditCards}
          cardsStatus={creditCardScheduleStatus}
          invoiceHistoryReady={historyReady}
          cardsWithUnconfirmedPayment={cardsWithUnconfirmedPayment}
          otherWarning={foldWarning}
        />
      </motion.div>

      {user?.uid && (
        <HomeBills uid={user.uid} {...(billsState ? { billsState } : {})} accounts={accounts} onOpenDebts={() => setCurrentPage('debts')} {...(debtSources ? { sources: debtSources } : {})}
          onOpen={() => setCurrentPage('contas-a-pagar')}
          onOpenMonths={() => { onOpenMonthlyDebt?.(); setCurrentPage('contas-a-pagar'); }} />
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

      {/* Mês passado ainda não conferido com o extrato */}
      {user?.uid && <MonthCloseNotice uid={user.uid} accounts={accounts} />}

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
                <>
                <DailyBriefingCard
                  transactions={txSet}
                  accounts={accounts}
                  cardOpenInvoicesCents={cardOwedCents}
                  currentMonth={todayYYYYMM}
                  budgets={budgetCoverageNotice === null ? budgets : []}
                  {...(briefingAllowed && recurringStatus === 'ready' && historyReady && !viewingOtherMonth ? { tasks: recurringTasks } : {})}
                  forecastStatus={recurringStatus}
                  pendingRecurringIncomeCents={pendingIncomeCents}
                  onNavigate={setCurrentPage}
                  {...(budgetCoverageNotice === null ? { onPropose: handleInsightPropose } : {})}
                />
                {budgetCoverageNotice && <p role="status" className="text-sm text-quantum-fgMuted">{budgetCoverageNotice}</p>}
                </>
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
        <DashboardHealth
          empty={financialDataStatus === 'empty'}
          hasData={hasFinancialData}
          coverageNotice={healthCoverageNotice}
          score={{
            metrics, loading: loadingMetrics, history: scoreHistory, selectedMonth: currentYYYYMM,
            savingsGoal: { percent: metaEcon, progress: goalProgress },
          }}
          copilot={{ insights: copilotInsights, coverageNotice: copilotCoverageNotice }}
          transactions={allTransactions}
          historyCoverage={historyCoverage}
          briefingAllowed={briefingAllowed}
          forecastNotice={riskCoverageWarning ?? (briefingNeedsCommitments && cashForecastBalanceReady
            ? (spendingCommitmentsStatus === 'loading'
              ? 'Projeção do Briefing IA pausada enquanto faturas e recorrências carregam.'
              : briefingHasUnconfirmedInvoice
                ? 'Projeção do Briefing IA pausada. Confira a data de pagamento da fatura.'
                : 'Projeção do Briefing IA pausada. Faturas ou recorrências não confirmadas.')
            : null)}
          briefing={{
            uid: user?.uid ?? '', kpis, categoryData: dashCategoryData, timeRange, dataLoading: dashLoading, budgets: budgetCoverageNotice === null ? budgetInsights : [],
          }}
          forecast={briefingForecastAvailable && !riskCoverageWarning ? forecast : null}
        />
      )}

      {view === 'projecoes' && (
        <DashboardProjections
          part={projectionPart}
          onPartChange={setProjectionPart}
          historyCoverage={historyCoverage}
          historyLoadingMore={historyLoadingMore}
          onLoadMoreHistory={onLoadMoreHistory}
          transactions={transactions}
          history={txSet}
          balance={saldo}
          forecastInput={{ timeline: cashTimeline, events: forecastEvents, isRegisteredBill }}
          cashForecastNotice={cashForecastNotice ?? riskCoverageWarning}
          weeklyCashflow={{ weeks: cashflowWeeks, futureEvents, historyNotice: weeklyHistoryNotice, recurringNotice: weeklyRecurringNotice }}
          budgetSummary={{ notice: budgetCoverageNotice, loading: budgetsLoading, count: monthBudgetCount, alertCount: monthBudgetAlertCount }}
          pendingIncomeCents={pendingIncomeCents}
          isCurrentMonth={!viewingOtherMonth}
          currentMonth={currentMonth}
          currentYear={currentYear}
          dashboard={dashboard}
          onNavigate={setCurrentPage}
        />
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
