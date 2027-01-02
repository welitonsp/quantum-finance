import { debtSchedule } from './features/bills/monthlyDebt';
import { ScenarioSink, type Scenario } from './features/intelligence/scenario';
import { useEffect, useLayoutEffect, useRef, useState, lazy, Suspense, useCallback, useMemo } from 'react';
import { groupOfCategory } from './shared/data/categoryCatalog';
import type { AppUser } from './shared/auth/appUser';
import { BrainCircuit, Loader2, X } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';

import { useTheme } from './contexts/ThemeContext';
import { PrivateMoneyWorkspace, privateMoneyWorkspaceTitle } from './components/PrivateMoneyWorkspace';
import type { DecisionContext } from './features/intelligence/decisions';
import { usePrivacy } from './contexts/PrivacyContext';
import { NavigationProvider, useNavigation } from './contexts/NavigationContext';
import { useTransactions } from './hooks/useTransactions';
import { useVersionNews } from './features/version/useVersionNews';
import { useAutoLoadFullHistory, isAutoLoadPausedForE2E } from './hooks/useAutoLoadFullHistory';
import { onlyReserveAccounts, reserveCents, useConfirmedBillPayments, useSpendingPower } from './hooks/useSpendingPower';
import { useFinancialData } from './hooks/useFinancialData';
import { useDashboardTotals } from './hooks/supabase/useDashboardTotalsSupabase';
import { useAccounts } from './hooks/useAccounts';
import { useRecurring } from './hooks/useRecurring';
import { useCategoryRules } from './hooks/useCategoryRules';
import { useCategories } from './hooks/useCategories';
import { useAppLogic } from './hooks/useAppLogic';
import { useCreditCards } from './hooks/useCreditCards';
import { markInvoicesWithoutDetail } from './lib/invoiceDetail';
import { hasUnconfirmedCurrentInvoiceTotal } from './lib/cardProjection';
import { todayLocalISO } from './shared/lib/txDate';
import { useDebts } from './hooks/useDebts';
import { sumAssetsCents, useAssets } from './hooks/useAssets';
import { getAccountsLiabilitiesCoverage } from './features/transactions/accountsNetWorth';
import type { DebtSources } from './features/bills/useMonthlyDebts';
import { useBills } from './features/bills/useBills';
import type { BillsRead } from './hooks/useSpendingPower';
import type { CardDebtsStatus } from './features/debts/CardDebtsSection';
import { cardsWithConfirmedPayments } from './features/debts/cardDebts';
import { useAiConsent } from './hooks/useAiConsent';
import { toCentavos as toBalanceCents } from './shared/schemas/financialSchemas';
import type { Centavos } from './shared/types/money';

import { ConfirmDeleteModal } from './app/ConfirmDeleteModal';
import { safeStorageGet, safeStorageSet } from './app/safeStorage';
import { useCategoryChanges } from './app/useCategoryChanges';
import { GOVERNANCE_VIEWS, HOJE_VIEWS, WORKSPACE_TABS, workspaceFor, pageGroupLabel } from './app/workspaceTabs';
import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { AppShell } from './shared/components/layout/AppShell';
import { MobileBottomNav } from './shared/components/layout/MobileBottomNav';
import { TopTabs } from './shared/components/layout/TopTabs';
import { ProjectionSwitch } from './features/simulation/ProjectionSwitch';
import { LoadingPage } from './shared/components/ui';
import OfflineIndicator from './shared/components/OfflineIndicator';
import DashboardContent from './components/DashboardContent';
import { getDashboardCommitmentsCoverage } from './components/dashboard/dashboardCommitmentsCoverage';
import TransactionForm from './features/transactions/TransactionForm';
import RuleFromEditPrompt from './features/transactions/RuleFromEditPrompt';
import { CHAT_NOTICE_HEIGHT, CHAT_PANEL_POSITION } from './features/ai-chat/chatPanelLayout';
import { ConversationMemory } from './features/ai-chat/ConversationMemory';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import { AiConsentGate } from './components/AiConsentGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { Transaction } from './shared/types/transaction';
import type { SettingsSectionId } from './components/CategorySettings';

// ─── Lazy-loaded pages ───────────────────────────────────────────────────────
const ReportsContent    = lazy(() => import('./features/reports/ReportsContent'));
const AIAssistantChat   = lazy(() =>
  import('./features/ai-chat/AIAssistantChat').then(m => ({ default: m.AIAssistantChat }))
);
const AccountsManager   = lazy(() => import('./features/transactions/AccountsManager'));
const CreditCardManager = lazy(() => import('./features/transactions/CreditCardManager'));
const BillsPage         = lazy(() => import('./features/bills/BillsPage'));
// Abertas por botão: fora do carregamento inicial.
const CategorySettings = lazy(() => import('./components/CategorySettings'));
const TransferForm = lazy(() => import('./features/transactions/TransferForm'));
const QuantumAIPage     = lazy(() => import('./components/QuantumAIPage'));
const HistoryPage       = lazy(() => import('./components/HistoryPage'));
const CommandPalette    = lazy(() => import('./components/CommandPalette'));
const SimulationCenter  = lazy(() => import('./features/simulation/SimulationCenter'));
const GemeloFinanceiro  = lazy(() => import('./features/simulation/GemeloFinanceiro'));
const PurchaseSimulator = lazy(() => import('./features/simulation/PurchaseSimulator'));
const DebtModule        = lazy(() => import('./features/debts/DebtModule'));
const ShoppingPage      = lazy(() => import('./features/shopping/ShoppingPage'));
const IRPage            = lazy(() => import('./features/ir/IRPage'));
const AntiTarifaPage    = lazy(() => import('./features/anti-tarifa/AntiTarifaPage'));
const SharedFinancePage = lazy(() => import('./features/shared-finance/SharedFinancePage'));
const TimelinePage      = lazy(() => import('./features/timeline/TimelinePage'));
const PlanningPage      = lazy(() => import('./features/planning/PlanningPage'));
const RemuneracaoPage   = lazy(() => import('./features/remuneracao/RemuneracaoPage'));
const PatrimonioPage    = lazy(() => import('./features/patrimonio/PatrimonioPage'));
const InvestmentsPage   = lazy(() => import('./features/investments/InvestmentsPage'));
const CopilotPage       = lazy(() => import('./features/copilot/CopilotPage'));
const GovernancePage    = lazy(() => import('./features/governance/GovernancePage'));
const VersionNewsCard   = lazy(() => import('./features/version/VersionNewsCard'));
const CalendarPage      = lazy(() => import('./features/calendar/CalendarPage'));

// ─── Quantum Loader ──────────────────────────────────────────────────────────
const QuantumLoader = () => (
  <div className="flex flex-col items-center justify-center h-64 gap-4">
    <Loader2 className="w-10 h-10 text-quantum-accent animate-spin" />
    <span className="text-xs text-quantum-fgMuted animate-pulse">Carregando módulo...</span>
  </div>
);

// ─── Constants ───────────────────────────────────────────────────────────────
const MESES_DO_ANO = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'] as const;

// ─── AuthenticatedApp ─────────────────────────────────────────────────────────
interface AuthenticatedAppProps {
  user:         AppUser;
  handleLogout: () => Promise<void>;
}
const AuthenticatedApp = ({ user, handleLogout }: AuthenticatedAppProps) => {
  const { theme, resolvedTheme, toggleTheme } = useTheme();
  const { isPrivacyMode, togglePrivacy } = usePrivacy();
  const {
    currentPage, setCurrentPage, currentMonth, currentYear,
    activeModule, setActiveModule,
    handlePrevMonth, handleNextMonth,
  } = useNavigation();
  const privateWorkspaceTitle = isPrivacyMode ? privateMoneyWorkspaceTitle(currentPage) : undefined;
  // H0.1c · Os valores são escondidos dentro das telas (valueMask). Só a tela que
  // a máscara não cobre (texto livre da IA) deixa de montar.
  const renderedPage = privateWorkspaceTitle ? '__privacidade__' : currentPage;
  const workspace = workspaceFor(renderedPage);
  const hojeView = HOJE_VIEWS[workspace];
  const governanceView = GOVERNANCE_VIEWS[renderedPage];

  const safeUID = user.uid;
  // A meta legada não tem dono verificável; não a atribua à conta ativa.
  const monthlyGoalKey = `quantum_monthly_goal:supabase:${safeUID}`;

  const [isSidebarCollapsed,     setIsSidebarCollapsed]     = useState(() => safeStorageGet('quantum_sidebar_collapsed', false));
  const [monthlyGoal,            setMonthlyGoal]            = useState(() => Number(safeStorageGet(monthlyGoalKey, 0)));
  const [isMobileMenuOpen,       setIsMobileMenuOpen]       = useState(false);
  const [isCommandPaletteOpen,   setIsCommandPaletteOpen]   = useState(false);
  const [onboardingDismissed,    setOnboardingDismissed]    = useState(() => safeStorageGet('quantum_onboarding_dismissed', false));

  useEffect(() => safeStorageSet('quantum_sidebar_collapsed', isSidebarCollapsed), [isSidebarCollapsed]);
  useEffect(() => safeStorageSet(monthlyGoalKey, monthlyGoal), [monthlyGoalKey, monthlyGoal]);
  useEffect(() => safeStorageSet('quantum_onboarding_dismissed', onboardingDismissed), [onboardingDismissed]);

  // Regras do usuário aplicadas em writes manuais; importação passa pelo LedgerService.
  const {
    asUserRules: userCategoryRules, rules: categoryRules, addRule, removeRule,
  } = useCategoryRules(safeUID);
  const { categories } = useCategories(safeUID);
  const {
    transactions: rawTransactions, loading, error: transactionsError, add, remove, removeBatch, update,
    bulkUpdateTransactions, isBulkUpdating,
    undoLastBulkUpdate, isUndoing, hasUndoSnapshot, clearBulkSnapshot,
    hasMoreTransactions, isLoadingMore, loadMoreFailures, loadedCount, loadMoreTransactions,
  } = useTransactions(safeUID, userCategoryRules);
  const { accounts, loadingAccounts, accountsLoadFailed, unassignedCashCents, cashPositionReady } =
    useAccounts(safeUID, true);
  const historyCoverage = loading || loadingAccounts ? 'loading' : transactionsError ? 'unavailable'
    : hasMoreTransactions ? 'partial' : 'complete';
  // Busca sozinho as páginas restantes (500 por página): sem isso, quem tem mais de
  // 500 lançamentos ficava com IA, briefing, projeção e orçamentos pausados até clicar
  // em "Carregar mais movimentações".
  useAutoLoadFullHistory({
    uid: safeUID,
    enabled: !loading && !transactionsError && !isAutoLoadPausedForE2E(),
    hasMore: hasMoreTransactions,
    isLoadingMore,
    failures: loadMoreFailures,
    loadMore: loadMoreTransactions,
  });
  const { recurringTasks, loading: recurringLoading, error: recurringError, readyForEstimates: recurringReady } = useRecurring(safeUID);
  // Espelho realtime do consentimento de IA (gate real é server-trusted, fail-closed).
  const { aiGranted: aiConsentGranted, loading: aiConsentLoading } = useAiConsent(safeUID);
  // totalFaturaCents: o que sai da conta nas faturas de agora. totalOwedCents: isso mais as
  // parcelas já compradas das próximas faturas, o passivo do patrimônio.
  const { totalFaturaCents, totalOwedCents: cardOwedCents, cards: creditCards, loading: creditCardsLoading, readyForEstimates: creditCardsReady } =
    useCreditCards(safeUID, rawTransactions);
  // Regra "fatura sem detalhe": pagamento de fatura sem nenhuma compra lançada
  // continua contando como gasto (mesma regra do dashboard_totals no banco).
  const transactions = useMemo(
    () => markInvoicesWithoutDetail(rawTransactions, creditCards),
    [rawTransactions, creditCards],
  );
  const { debts, loading: debtsLoading, error: debtsError, readyForEstimates: debtsReady } = useDebts(safeUID);
  const { assets, status: assetsStatus } = useAssets(safeUID);
  const assetsCents = useMemo(() => sumAssetsCents(assets), [assets]);
  const dashboardCommitmentsCoverage = getDashboardCommitmentsCoverage({
    requiresFullCount: true,
    debts: { loading: debtsLoading, error: !!debtsError, readyForEstimates: debtsReady },
    recurring: { loading: recurringLoading, error: !!recurringError, readyForEstimates: recurringReady },
    cards: { loading: creditCardsLoading, readyForEstimates: creditCardsReady },
  });
  // Dívidas · lote A: o saldo dos cartões só aparece com histórico completo e cartões confirmados.
  const debtCardsStatus: CardDebtsStatus = creditCardsLoading || historyCoverage === 'loading' ? 'loading'
    : !creditCardsReady || historyCoverage === 'unavailable' ? 'unavailable'
      : historyCoverage === 'complete' ? 'ready' : 'partial';
  const invoiceReferenceDate = todayLocalISO();
  const debtCards = useMemo(
    () => currentPage === 'debts' && debtCardsStatus === 'ready' ? cardsWithConfirmedPayments(creditCards, transactions, invoiceReferenceDate) : creditCards,
    [currentPage, debtCardsStatus, creditCards, transactions, invoiceReferenceDate],
  );
  const accountsCardInvoiceDateUnconfirmed = useMemo(
    () => (currentPage === 'accounts' || currentPage === 'patrimonio') && historyCoverage === 'complete' && creditCardsReady &&
      hasUnconfirmedCurrentInvoiceTotal(creditCards, transactions, invoiceReferenceDate),
    [currentPage, historyCoverage, creditCardsReady, creditCards, transactions, invoiceReferenceDate],
  );
  const accountsLiabilitiesCoverage = getAccountsLiabilitiesCoverage({
    cardsLoading: creditCardsLoading,
    cardsReady: creditCardsReady,
    debtsLoading,
    debtsReady: debtsError === null && (debtsReady === true),
    hasCards: creditCards.length > 0,
    cardInvoiceDateUnconfirmed: accountsCardInvoiceDateUnconfirmed,
    historyCoverage,
    assetsStatus,
  });
  // Saldo restante das dívidas ativas: passivo do patrimônio e do endividamento.
  const debtsRemainingCents = useMemo(
    () => debts.reduce((sum, d) => (d.active ? sum + Math.max(0, d.remainingCents) : sum), 0) as Centavos,
    [debts],
  );
  // Receitas/despesas/saldo somados no banco (todas as transações, não só as 500 carregadas).
  const serverTotals = useDashboardTotals(safeUID, currentMonth, currentYear, transactions);
  const { displayedTransactions, moduleBalances, categoryData, topExpensesData, allTransactions } =
    useFinancialData(transactions, activeModule, currentMonth, currentYear, accounts, categories,
      (cardOwedCents + debtsRemainingCents) as Centavos, serverTotals, unassignedCashCents);
  // Quanto já deve em cada mês (Hoje e Contas a pagar): só soma com tudo confirmado.
  const [billsView, setBillsView] = useState<'mes' | 'meses'>('mes');
  const debtSources = useMemo((): DebtSources => ({
    status: historyCoverage === 'loading' || recurringLoading || debtsLoading || creditCardsLoading ? 'loading'
      : historyCoverage === 'complete' && !recurringError && recurringReady === true && !debtsError && debtsReady === true && creditCardsReady ? 'ready' : 'unavailable',
    tasks: recurringTasks, debts, cards: creditCards, transactions: allTransactions,
  }), [historyCoverage, recurringLoading, recurringError, recurringReady, debtsLoading, debtsError, debtsReady,
    creditCardsLoading, creditCardsReady, recurringTasks, debts, creditCards, allTransactions]);
  const overallBalance = moduleBalances?.geral?.saldo;
  const simulationStartingBalanceCents =
    typeof overallBalance === 'number' && Number.isFinite(overallBalance)
      && ((activeModule === 'geral' && cashPositionReady === true))
      ? toBalanceCents(overallBalance)
      : null;

  // A consulta local do chat usa o mesmo motor e as mesmas coberturas do painel Hoje.
  // Usa o histórico inteiro, jamais o mês selecionado ou uma amostra enviada à IA.
  const spendingTxs = allTransactions.length > 0 ? allTransactions : displayedTransactions;
  const spendingCashBasis = unassignedCashCents !== undefined;
  // Uma leitura de my_bills alimenta o Resumo e a resposta do chat.
  const billsState = useBills(safeUID);
  const rawBillsRead = useMemo<BillsRead>(() => ({
    status: billsState.failed || debtSources.status === 'unavailable' ? 'unavailable'
      : billsState.loading || debtSources.status === 'loading' ? 'loading' : 'ready',
    bills: billsState.bills, today: invoiceReferenceDate, transactions: spendingTxs,
  }), [billsState.failed, billsState.loading, billsState.bills, debtSources.status, invoiceReferenceDate, spendingTxs]);
  const billsRead = useConfirmedBillPayments(safeUID, rawBillsRead);
  const spendingBasisConfirmed = (accounts.length > 0 || spendingTxs.length > 0)
    && historyCoverage === 'complete'
    && simulationStartingBalanceCents !== null
    && dashboardCommitmentsCoverage.spendingCommitmentsStatus === 'ready'
    && (!spendingCashBasis || (!onlyReserveAccounts(accounts)
      && !hasUnconfirmedCurrentInvoiceTotal(creditCards, spendingTxs, invoiceReferenceDate)));
  const spendingPower = useSpendingPower({
    saldo: spendingBasisConfirmed && typeof overallBalance === 'number' ? overallBalance : 0,
    recurringTasks: spendingBasisConfirmed ? recurringTasks : [],
    cardInvoiceCents: spendingBasisConfirmed ? totalFaturaCents : 0 as Centavos,
    currentYYYYMM: invoiceReferenceDate.slice(0, 7),
    subtractCardInvoice: spendingCashBasis,
    reservedCents: spendingBasisConfirmed && spendingCashBasis ? reserveCents(accounts) : 0 as Centavos,
    billsRead,
  });
  const timelineDebts = useMemo(() => {
    if (renderedPage !== 'timeline' || billsRead.status !== 'ready' || spendingPower.commitmentsIssue
      || billsRead.bills.some(b => b.status !== 'paga' && (b.dueDate <= invoiceReferenceDate || b.status === 'a_conferir'))) return null;
    return debtSchedule(invoiceReferenceDate, billsRead.bills, debts, allTransactions, recurringTasks);
  }, [renderedPage, billsRead, spendingPower.commitmentsIssue, invoiceReferenceDate, debts, allTransactions, recurringTasks]);
  const spendingPowerConfirmed = !isPrivacyMode && spendingBasisConfirmed && !spendingPower.commitmentsIssue;

  // Onboarding — condição sempre derivada do estado real (nunca um "passo" artificial):
  // some sozinho assim que o usuário tiver 1+ conta ou 1+ transação. "Pular" só evita
  // reaparecer enquanto ambos continuam vazios. Aguarda os 2 primeiros snapshots
  // (loading/loadingAccounts) para não piscar o wizard antes dos dados carregarem.
  // Leitura que falhou não é cadastro vazio: sem isso, quem já usa o app via o "bem-vindo".
  const showOnboarding = !onboardingDismissed && !loading && !loadingAccounts
    && !transactionsError && !accountsLoadFailed && accounts.length === 0 && transactions.length === 0;

  const [isTransferFormOpen,    setIsTransferFormOpen]    = useState(false);
  const [transferInitialValues, setTransferInitialValues] = useState<import('./features/transactions/TransferForm').TransferInitialValues>({});

  const {
    isAIChatOpen, setIsAIChatOpen, isFormOpen, setIsFormOpen, isSettingsOpen, setIsSettingsOpen,
    transactionToEdit, setTransactionToEdit, transactionToDelete, setTransactionToDelete,
    handleImport, handleSaveTransaction, confirmDelete, handleBatchDelete,
  } = useAppLogic(user, update, add, remove, removeBatch);
  // Somente para os motores locais. O provedor continua limitado ao recorte visível.
  const [scenario, setScenario] = useState<Scenario | null>(null);
  const decisionContext = useMemo<DecisionContext | undefined>(() => {
    if (!isAIChatOpen || isPrivacyMode || !aiConsentGranted || aiConsentLoading) return undefined;
    const confirmed = historyCoverage === 'complete' && creditCardsReady && !creditCardsLoading
      && !hasUnconfirmedCurrentInvoiceTotal(creditCards, allTransactions, invoiceReferenceDate);
    return {
      today: invoiceReferenceDate, transactions: allTransactions, scenario,
      accounts: !loadingAccounts && !accountsLoadFailed && cashPositionReady ? accounts : null,
      tasks: recurringReady && !recurringLoading && !recurringError ? recurringTasks : null,
      cards: confirmed ? creditCards : null, invoices: confirmed ? totalFaturaCents : null, cardOwed: confirmed ? cardOwedCents : null,
      debts: debtsReady && !debtsLoading && !debtsError ? debts : null,
      bills: billsRead.status === 'ready' ? billsRead.bills : null,
      commitmentsIssue: spendingPower.commitmentsIssue,
      assetsCents: assetsStatus === 'ready' ? assetsCents : null,
      cash: spendingCashBasis && !accountsLoadFailed ? simulationStartingBalanceCents : null,
    };
  }, [scenario, isAIChatOpen, isPrivacyMode, aiConsentGranted, aiConsentLoading, historyCoverage, creditCardsReady,
    creditCardsLoading, creditCards, allTransactions, invoiceReferenceDate, loadingAccounts, accountsLoadFailed,
    cashPositionReady, accounts, recurringReady, recurringLoading, recurringError, recurringTasks, totalFaturaCents, cardOwedCents,
    debtsReady, debtsLoading, debtsError, debts, billsRead, spendingPower.commitmentsIssue, assetsStatus, assetsCents, spendingCashBasis, simulationStartingBalanceCents]);

  // Submódulo de Configurações a abrir (Governança leva direto a Categorias).
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | undefined>(undefined);
  const { news: versionNews, markSeen: markVersionSeen } = useVersionNews();
  const openVersionPanel = () => { markVersionSeen(); setSettingsSection('versao'); setIsSettingsOpen(true); };
  const closeSettings = () => { setIsSettingsOpen(false); setSettingsSection(undefined); };

  const { ruleOffer, setRuleOffer, saveTransaction, confirmRuleFromEdit, changeCardCategory } = useCategoryChanges({
    transactionToEdit, handleSaveTransaction, categoryRules, addRule, removeRule, bulkUpdateTransactions, undoLastBulkUpdate,
  });
  // Gasto do dia a dia: sem o grupo Pagamento de cartão (as compras já entram uma a uma).
  const spendCategories = useMemo(() => categories
    .filter(c => c.isActive && c.type !== 'entrada' && !groupOfCategory(c).outOfSpending).map(c => c.name), [categories]);

  // As duas projeções dividem a aba do Gêmeo; a troca fica dentro da tela.
  const tabPage = currentPage === 'simulation' ? 'gemelo' : workspaceFor(currentPage);
  const pageTabs = WORKSPACE_TABS.find(tabs => tabs.some(tab => tab.id === tabPage));
  // A primeira aba é o destino de entrada do grupo nos dois menus.
  const activeSection = pageTabs?.[0]?.id ?? currentPage;
  const chatTriggerRef = useRef<HTMLButtonElement>(null);
  const privacyToggleRef = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (!isPrivacyMode || !isAIChatOpen) return;
    setIsAIChatOpen(false);
    chatTriggerRef.current = null;
    privacyToggleRef.current?.focus({ preventScroll: true });
  }, [isPrivacyMode, isAIChatOpen, setIsAIChatOpen]);

  const openChat = useCallback((trigger: HTMLButtonElement) => {
    if (isPrivacyMode) return;
    chatTriggerRef.current = trigger;
    setIsAIChatOpen(true);
  }, [isPrivacyMode, setIsAIChatOpen]);
  const closeChat = useCallback(() => {
    setIsAIChatOpen(false);
    const trigger = chatTriggerRef.current;
    if (trigger?.isConnected) trigger.focus({ preventScroll: true });
  }, [setIsAIChatOpen]);
  const focusConsentClose = useCallback((button: HTMLButtonElement | null) => {
    button?.focus({ preventScroll: true });
  }, []);

  // setActiveModule é gerido pela Sidebar; não deve ser tocado pelo fluxo de edição
  void setActiveModule;

  const openEditTransaction = useCallback((tx: Transaction) => {
    setTransactionToEdit(tx);
    setIsFormOpen(true);
  }, [setTransactionToEdit, setIsFormOpen]);

  const openNewTransaction = useCallback(() => {
    setTransactionToEdit(null);
    setIsFormOpen(true);
  }, [setTransactionToEdit, setIsFormOpen]);

  const handleCloseForm = useCallback(() => {
    setIsFormOpen(false);
    setTransactionToEdit(null);
  }, [setIsFormOpen, setTransactionToEdit]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key?.toLowerCase() === 'k') {
        e.preventDefault();
        setIsCommandPaletteOpen(prev => !prev);
        return;
      }
      if (e.key === 'Escape' && isAIChatOpen && !aiConsentLoading && !aiConsentGranted) {
        closeChat();
        return;
      }
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA'].includes(target.tagName)) return;
      if (e.altKey && e.key?.toLowerCase() === 'p') { e.preventDefault(); togglePrivacy(); }
      if (e.altKey && e.key?.toLowerCase() === 'n') { e.preventDefault(); openNewTransaction(); }
      if (e.key === 'Escape') {
        setIsCommandPaletteOpen(false);
        setIsFormOpen(false);
        setIsAIChatOpen(false);
        setTransactionToDelete(null);
        setIsMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [openNewTransaction, togglePrivacy, setIsFormOpen, setIsAIChatOpen, setTransactionToDelete, isAIChatOpen, aiConsentLoading, aiConsentGranted, closeChat]);

  return (
    <div className="flex h-screen h-[100dvh] overflow-hidden font-sans transition-colors duration-500 relative">
      {/* Abaixo de lg o menu inferior ocupa a base: o aviso sobe para não cobri-lo. */}
      <Toaster position="bottom-right" containerClassName="max-lg:!bottom-[calc(5.5rem+env(safe-area-inset-bottom))]" />
      <OfflineIndicator />
      <ConfirmDeleteModal
        transaction={transactionToDelete}
        onCancel={() => setTransactionToDelete(null)}
        onConfirm={confirmDelete}
      />
      {showOnboarding && (
        <OnboardingWizard
          onCreateAccount={() => { setCurrentPage('accounts'); setOnboardingDismissed(true); }}
          onCreateTransaction={() => { setIsFormOpen(true); setOnboardingDismissed(true); }}
          onDismiss={() => setOnboardingDismissed(true)}
        />
      )}

      <AppShell
        pageKey={currentPage}
        sidebar={
          <Sidebar
            activeSection={activeSection}
            user={user}
            isMobileMenuOpen={isMobileMenuOpen}
            setIsMobileMenuOpen={setIsMobileMenuOpen}
            isSidebarCollapsed={isSidebarCollapsed}
            setIsSettingsOpen={setIsSettingsOpen}
            handleLogout={handleLogout}
            onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
            onOpenVersion={openVersionPanel}
          />
        }
        header={
          <Header
            currentPage={workspaceFor(currentPage)}
            currentMonth={currentMonth}
            currentYear={currentYear}
            handlePrevMonth={handlePrevMonth}
            handleNextMonth={handleNextMonth}
            nomeMeses={MESES_DO_ANO as unknown as string[]}
            theme={theme}
            resolvedTheme={resolvedTheme}
            toggleTheme={toggleTheme}
            isSidebarCollapsed={isSidebarCollapsed}
            setIsSidebarCollapsed={setIsSidebarCollapsed}
            isMobileMenuOpen={isMobileMenuOpen}
            setIsMobileMenuOpen={setIsMobileMenuOpen}
            isFormOpen={isFormOpen}
            setIsFormOpen={setIsFormOpen}
            onOpenTransferForm={() => setIsTransferFormOpen(true)}
            user={user}
            transactions={transactions}
            allTransactions={allTransactions}
            saldoCents={moduleBalances?.geral ? toBalanceCents(moduleBalances.geral.saldo) : null}
            handleImport={handleImport}
            privacyToggleRef={privacyToggleRef}
            userRules={userCategoryRules}
            onOpenCommandPalette={() => setIsCommandPaletteOpen(true)}
          />
        }
        bottomNav={
          <MobileBottomNav
            activeSection={activeSection}
            currentPage={currentPage}
            onNavigate={target => target === 'new-transaction' ? openNewTransaction() : setCurrentPage(target)}
            isMenuOpen={isMobileMenuOpen}
            onOpenMenu={() => setIsMobileMenuOpen(true)}
          />
        }
      >
        {versionNews && (
          <Suspense fallback={null}>
            <VersionNewsCard since={versionNews.since} onOpen={openVersionPanel} onDismiss={markVersionSeen} />
          </Suspense>
        )}
        {pageTabs && <TopTabs tabs={pageTabs} activeTab={tabPage} onTabChange={setCurrentPage} />}
        {tabPage === 'gemelo' && !privateWorkspaceTitle && <ProjectionSwitch page={currentPage} onChange={setCurrentPage} />}
        <ErrorBoundary label={pageGroupLabel(currentPage)} resetKey={currentPage}>
          <Suspense fallback={<QuantumLoader />}>
                {workspace === 'dashboard' && (
                  <button type="button" className="btn-quantum-secondary mb-3 min-h-11" aria-expanded={renderedPage !== workspace}
                    onClick={() => setCurrentPage(renderedPage === workspace ? 'copilot' : 'dashboard')}>
                    <BrainCircuit aria-hidden="true" className="h-4 w-4" />
                    {renderedPage === workspace ? 'Analisar meu mês' : 'Fechar análise'}
                  </button>
                )}
                {workspace === 'planning' && (
                  <button type="button" className="btn-quantum-secondary mb-3 min-h-11" aria-expanded={renderedPage === 'shared-finance'}
                    onClick={() => setCurrentPage(renderedPage === 'shared-finance' ? 'planning' : 'shared-finance')}>
                    {renderedPage === 'shared-finance' ? 'Fechar divisão de despesas' : 'Dividir despesas'}
                  </button>
                )}
                {renderedPage === 'timeline' && (
                  <button type="button" className="btn-quantum-secondary mb-3 min-h-11" onClick={() => setCurrentPage('hoje-projecoes')}>
                    Fechar detalhe dos 90 dias
                  </button>
                )}
                {privateWorkspaceTitle && <PrivateMoneyWorkspace title={privateWorkspaceTitle} />}
                {(['copilot', 'quantum', 'anti-tarifa'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'copilot' ? (
                      <CopilotPage
                        reviewTasks={recurringReady && !recurringLoading && !recurringError ? recurringTasks : undefined}
                        localData={{
                          transactions,
                          loading,
                          error: transactionsError,
                          hasMore: hasMoreTransactions,
                          filtered: false,
                        }}
                        aiGranted={aiConsentGranted}
                        aiLoading={aiConsentLoading}
                        onOpenChat={openChat}
                      />
                    ) : aiConsentLoading ? (
                      <LoadingPage label="Verificando consentimento de IA..." />
                    ) : (
                      <AiConsentGate
                        aiGranted={aiConsentGranted}
                        loading={false}
                        onOpenPrivacy={() => setCurrentPage('cofre-privacidade')}
                      >
                        {renderedPage === 'quantum' && (
                          <QuantumAIPage
                            transactions={displayedTransactions}
                            allTransactions={allTransactions}
                            balances={moduleBalances}
                            coverage={historyCoverage}
                            recurringTasks={recurringTasks}
                            recurringCoverage={recurringLoading ? 'loading' : recurringError ? 'unavailable' : 'complete'}
                            loadingMore={isLoadingMore}
                            onLoadMore={loadMoreTransactions}
                            currentMonth={currentMonth}
                            currentYear={currentYear}
                          />
                        )}
                        {renderedPage === 'anti-tarifa' && <AntiTarifaPage uid={safeUID} />}
                      </AiConsentGate>
                    )}
                  </>
                )}
                    {renderedPage === 'timeline' && (
                      <TimelinePage
                        debtEvents={timelineDebts ?? undefined}
                        today={invoiceReferenceDate}
                        transactions={allTransactions}
                        recurringTasks={recurringTasks}
                        currentBalanceCents={toBalanceCents(moduleBalances?.geral?.saldo ?? 0) as Centavos}
                        cards={activeModule === 'geral' && cashPositionReady && spendingCashBasis ? creditCards : undefined}
                        status={historyCoverage !== 'complete' ? historyCoverage
                          : recurringLoading || creditCardsLoading || billsRead.status === 'loading' || spendingPower.commitmentsIssue === 'loading' ? 'loading'
                          : !timelineDebts || !recurringReady || recurringError || !creditCardsReady || accountsLoadFailed
                            || !Number.isFinite(moduleBalances?.geral?.saldo)
                            || (spendingCashBasis && (!cashPositionReady || hasUnconfirmedCurrentInvoiceTotal(creditCards, allTransactions, invoiceReferenceDate)))
                            ? 'unavailable' : 'ready'}
                      />
                    )}
                    {renderedPage === 'shared-finance' && (
                      <SharedFinancePage uid={safeUID} displayName={user?.displayName ?? 'Você'} {...(user?.email ? { email: user.email } : {})} />
                    )}
                {hojeView && (
                  <DashboardContent
                    key={hojeView === 'projecoes' ? 'projecoes' : 'hoje'}
                    view={hojeView}
                    user={user}
                    transactions={displayedTransactions}
                    allTransactions={allTransactions}
                    loading={loading}
                    moduleBalances={moduleBalances}
                    categoryData={categoryData}
                    topExpensesData={topExpensesData}
                    monthlyGoal={monthlyGoal}
                    setMonthlyGoal={setMonthlyGoal}
                    onSaveTransaction={saveTransaction}
                    onEditTransaction={openEditTransaction}
                    onDeleteRequest={setTransactionToDelete}
                    onBatchDelete={handleBatchDelete}
                    isFormOpen={isFormOpen}
                    setIsFormOpen={setIsFormOpen}
                    transactionToEdit={transactionToEdit}
                    setTransactionToEdit={setTransactionToEdit}
                    onCloseForm={handleCloseForm}
                    accounts={accounts}
                    recurringTasks={recurringTasks}
                    categories={categories}
                    creditCards={creditCards}
                    creditCardScheduleStatus={creditCardsLoading ? 'loading' : creditCardsReady ? 'ready' : 'unavailable'}
                    totalFaturaCents={totalFaturaCents}
                    cardOwedCents={cardOwedCents}
                    debtsRemainingCents={debtsRemainingCents}
                    assetsCents={assetsCents}
                    saldoIsCash={unassignedCashCents !== undefined}
                    cashForecastBalanceReady={(activeModule === 'geral' && cashPositionReady === true)}
                    {...dashboardCommitmentsCoverage}
                    briefingAllowed={!isPrivacyMode && !aiConsentLoading && aiConsentGranted}
                    historyCoverage={historyCoverage}
                    historyLoadingMore={isLoadingMore}
                    onBatchImport={handleImport}
                    userRules={userCategoryRules}
                    debtSources={debtSources}
                    billsState={billsState}
                    sharedSpendingPower={spendingPower}
                    onOpenMonthlyDebt={() => setBillsView('meses')}
                    onLoadMoreHistory={loadMoreTransactions}
                    monthlyTotalsStatus={
                      (activeModule !== 'geral' || !serverTotals)
                        ? (transactions.length > 0 && !transactionsError ? 'partial' : 'unavailable')
                        : undefined
                    }
                  />
                )}
                {(['history', 'accounts', 'cards', 'contas-a-pagar', 'recurring'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'accounts'  && (
                      <AccountsManager
                        uid={safeUID}
                        liabilitiesCoverage={accountsLiabilitiesCoverage}
                        cardInvoiceCents={cardOwedCents}
                        debtsRemainingCents={debtsRemainingCents}
                        assetsCents={assetsCents}
                        transactions={allTransactions}
                        historyCoverage={historyCoverage}
                        cards={creditCards}
                      />
                    )}
                    {renderedPage === 'cards'     && (
                      <CreditCardManager
                        uid={safeUID}
                        transactions={allTransactions}
                        accounts={accounts}
                        historyCoverage={historyCoverage}
                        historyLoadingMore={isLoadingMore}
                        onLoadMoreHistory={loadMoreTransactions}
                        categories={spendCategories}
                        onChangeCategory={changeCardCategory}
                      />
                    )}
                    {renderedPage === 'contas-a-pagar' && (
                      <BillsPage uid={safeUID} accounts={accounts} creditCards={creditCards} transactions={allTransactions} onOpenCards={() => setCurrentPage('cards')}
                        onOpenDebts={() => setCurrentPage('debts')} debtSources={debtSources} billsState={billsState} initialView={billsView} onLeave={() => setBillsView('mes')} />
                    )}
                    {renderedPage === 'history'   && (
                      <HistoryPage
                        transactions={displayedTransactions}
                        allTransactions={allTransactions}
                        currentYear={currentYear}
                        currentMonth={currentMonth}
                        activeModule={activeModule}
                        loading={loading}
                        onEdit={openEditTransaction}
                        onDeleteRequest={setTransactionToDelete}
                        onBatchDelete={handleBatchDelete}
                        onBatchImport={handleImport}
                        importRules={userCategoryRules}
                        onBulkUpdate={bulkUpdateTransactions}
                        isBulkUpdating={isBulkUpdating}
                        undoLastBulkUpdate={undoLastBulkUpdate}
                        isUndoing={isUndoing}
                        hasUndoSnapshot={hasUndoSnapshot}
                        clearBulkSnapshot={clearBulkSnapshot}
                        uid={safeUID}
                        categories={categories}
                        hasMoreTransactions={hasMoreTransactions}
                        isLoadingMore={isLoadingMore}
                        loadedCount={loadedCount}
                        loadMoreTransactions={loadMoreTransactions}
                        onAddNew={() => setIsFormOpen(true)}
                        cards={creditCards}
                        debts={debts}
                        categoryRules={categoryRules}
                        onAddRule={addRule}
                        onRemoveRule={removeRule}
                      />
                    )}
                  </>
                )}
                {(['reports', 'calendar'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'reports'  && !privateWorkspaceTitle && (
                      <ReportsContent
                        transactions={allTransactions}
                        accounts={accounts}
                        accountBalancesConfirmed={cashPositionReady === true}
                        categories={categories}
                        coverage={historyCoverage}
                        loadingMore={isLoadingMore}
                        onLoadMore={() => { void loadMoreTransactions(); }}
                      />
                    )}
                    {renderedPage === 'calendar' && <CalendarPage uid={safeUID} transactions={allTransactions} />}
                  </>
                )}
                {(['planning', 'debts', 'simulation', 'gemelo', 'purchase-simulator'] as const).some(t => t === renderedPage) && (
                  <>
                    {workspace === 'planning'              && <ScenarioSink.Provider value={isAIChatOpen && aiConsentGranted && !aiConsentLoading && !isPrivacyMode ? setScenario : null}><PlanningPage
                      uid={safeUID}
                      assets={assetsStatus === 'ready' ? assets : []}
                      tasks={recurringReady ? recurringTasks : []}
                      available={spendingPowerConfirmed ? spendingPower.availableCents : null}
                      privateMode={isPrivacyMode}
                      categories={categories}
                    /></ScenarioSink.Provider>}
                    {renderedPage === 'debts'              && (
                      <DebtModule
                        uid={safeUID}
                        cards={debtCards}
                        cardsStatus={debtCardsStatus}
                        transactions={transactions}
                      />
                    )}
                    {renderedPage === 'gemelo'             && (
                      <GemeloFinanceiro
                        uid={safeUID}
                        recurringTasks={recurringTasks}
                        debts={debts}
                        creditCards={creditCards}
                        historyCoverage={historyCoverage}
                        commitmentCoverage={
                          recurringLoading || debtsLoading || creditCardsLoading ? 'loading'
                            : recurringError !== null || debtsError !== null || !creditCardsReady
                              || ((recurringReady !== true || debtsReady !== true)) ? 'unavailable'
                              : 'complete'
                        }
                        transactions={allTransactions}
                        startingBalanceCents={simulationStartingBalanceCents}
                        confirmedCashBasis={activeModule === 'geral'
                          && cashPositionReady === true && unassignedCashCents !== undefined}
                      />
                    )}
                    {renderedPage === 'simulation'         && (
                      <SimulationCenter
                        historyCoverage={historyCoverage}
                        transactions={allTransactions}
                        startingBalanceCents={simulationStartingBalanceCents}
                      />
                    )}
                    {renderedPage === 'purchase-simulator' && (
                      <PurchaseSimulator
                        availableCents={spendingPowerConfirmed ? spendingPower.availableCents : null}
                        transactions={allTransactions}
                        balances={moduleBalances}
                        uid={safeUID}
                        creditCards={creditCards}
                        onRegisterPurchase={(prefill) => {
                          setTransactionToEdit(prefill as Transaction);
                          setIsFormOpen(true);
                        }}
                      />
                    )}
                  </>
                )}
                {renderedPage === 'shopping'   && <ShoppingPage availableCents={spendingPowerConfirmed ? spendingPower.availableCents : null} uid={safeUID} transactions={allTransactions} historyComplete={historyCoverage === 'complete'} />}
                {renderedPage === 'remuneracao' && <RemuneracaoPage uid={safeUID} mode="monthly" />}
                {renderedPage === 'remuneracao-anual' && <RemuneracaoPage uid={safeUID} mode="annual" />}
                {renderedPage === 'ir'          && <IRPage key={safeUID} uid={safeUID} />}
                {renderedPage === 'patrimonio' && <PatrimonioPage uid={safeUID} cardInvoiceCents={cardOwedCents} liabilitiesCoverage={accountsLiabilitiesCoverage} />}
                {renderedPage === 'investimentos' && (
                  <InvestmentsPage uid={safeUID} transactions={allTransactions} historyCoverage={historyCoverage} onAddTransaction={add} />
                )}
                {governanceView && <GovernancePage view={governanceView} uid={safeUID} onOpenCategories={() => { setSettingsSection('categorias'); setIsSettingsOpen(true); }} />}
          </Suspense>
        </ErrorBoundary>
      </AppShell>

      {/* No celular o acesso fica na análise do mês, sem botão flutuando sobre ações. */}
      {!isPrivacyMode && !isMobileMenuOpen && (
        <button
          type="button"
          onClick={event => openChat(event.currentTarget)}
          aria-label="Abrir assistente Quantum AI"
          aria-haspopup="dialog"
          data-testid="ai-chat-fab"
          className="fixed bottom-8 right-8 z-30 hidden h-14 w-14 items-center justify-center rounded-2xl border border-white/20 bg-quantum-accent shadow-lg hover:bg-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quantum-accent lg:flex short:!hidden"
        >
          <BrainCircuit aria-hidden="true" className="h-7 w-7 text-[var(--q-on-accent)]" />
        </button>
      )}

      {isSettingsOpen && (
        <ErrorBoundary label="Configurações">
          <Suspense fallback={null}>
            <CategorySettings
              uid={safeUID}
              onClose={closeSettings}
              initialSection={settingsSection}
              onNavigate={(page) => { closeSettings(); setCurrentPage(page); }}
              transactions={transactions}
              onRecategorize={async (ids, category) => { await bulkUpdateTransactions(ids, { category }); }}
            />
          </Suspense>
        </ErrorBoundary>
      )}
      {!isPrivacyMode && (isAIChatOpen && !aiConsentLoading && !aiConsentGranted ? (
        <div
          className={`${CHAT_PANEL_POSITION} ${CHAT_NOTICE_HEIGHT} rounded-3xl bg-quantum-card shadow-2xl`}
          role="dialog"
          aria-label="Consentimento de IA necessário"
        >
          <button
            type="button"
            ref={focusConsentClose}
            onClick={closeChat}
            aria-label="Fechar aviso de consentimento"
            className="absolute right-2 top-2 z-10 grid h-11 w-11 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
          >
            <X className="w-4 h-4" />
          </button>
          <AiConsentGate
            aiGranted={false}
            loading={false}
            onOpenPrivacy={() => { setIsAIChatOpen(false); setCurrentPage('cofre-privacidade'); }}
          >
            <span />
          </AiConsentGate>
        </div>
      ) : (
        <ErrorBoundary label="Assistente IA">
          <Suspense fallback={null}>
            <AIAssistantChat
              uid={safeUID}
              transactions={displayedTransactions}
              balances={moduleBalances}
              historyCoverage={historyCoverage}
              loadingMore={isLoadingMore}
              onLoadMore={loadMoreTransactions}
              period={{ month: currentMonth, year: currentYear }}
              accounts={accounts}
              recurringTasks={recurringTasks}
              decisionContext={decisionContext}
              spendingPower={spendingPowerConfirmed ? spendingPower : null}
              isOpen={isAIChatOpen && !aiConsentLoading}
              onClose={closeChat}
              onRegisterPurchase={(prefill) => {
                setTransactionToEdit(prefill as Transaction);
                setIsFormOpen(true);
                setIsAIChatOpen(false);
              }}
              // Movimentações/Dashboard derivam do listener realtime (`useTransactions`
              // → onSnapshot), então a escrita do agente já aparece automaticamente.
              // Hook explícito mantido para futura invalidação de caches não-realtime.
              onActionExecuted={() => {}}
            />
          </Suspense>
        </ErrorBoundary>
      ))}
      <ErrorBoundary label="Busca ⌘K">
        <Suspense fallback={null}>
          <CommandPalette
            isOpen={isCommandPaletteOpen}
            onClose={() => setIsCommandPaletteOpen(false)}
            onNewTransaction={openNewTransaction}
          />
        </Suspense>
      </ErrorBoundary>
      {isFormOpen && (
        <TransactionForm
          key={transactionToEdit ? `edit:${transactionToEdit.id ?? 'prefill'}` : 'new'}
          uid={safeUID}
          onSave={saveTransaction}
          editingTransaction={transactionToEdit}
          keyboardSuspended={isCommandPaletteOpen}
          onCancelEdit={handleCloseForm}
          creditCards={creditCards}
          debts={debts}
        />
      )}
      {ruleOffer && (
        <RuleFromEditPrompt
          offer={ruleOffer}
          transactions={transactions}
          rules={categoryRules}
          onConfirm={confirmRuleFromEdit}
          onClose={() => setRuleOffer(null)}
        />
      )}
      {isTransferFormOpen && (
        <Suspense fallback={null}>
          <TransferForm
            uid={safeUID}
            accounts={accounts}
            initialValues={transferInitialValues}
            onClose={() => { setIsTransferFormOpen(false); setTransferInitialValues({}); }}
          />
        </Suspense>
      )}
    </div>
  );
};

// ─── Root ─────────────────────────────────────────────────────────────────────
const SupabaseAuthGate = lazy(() => import('./shared/auth/SupabaseAuthGate'));

function SupabaseApp() {
  return (
    <Suspense fallback={<QuantumLoader />}>
      <SupabaseAuthGate>
        {(appUser, logout) => (
          <NavigationProvider key={appUser.uid}>
            <ErrorBoundary label="Quantum Finance">
              <AuthenticatedApp
                user={appUser}
                handleLogout={async () => {
                  // Privacidade (F-10): descarta memória de conversa do chat ao sair.
                  ConversationMemory.purgeAll();
                  try { await logout(); } catch { toast.error('Erro ao sair.'); }
                }}
              />
            </ErrorBoundary>
          </NavigationProvider>
        )}
      </SupabaseAuthGate>
    </Suspense>
  );
}

export default function App() {
  useEffect(() => {
    // Remove apenas o log antigo de avaliações, que guardava descrições de
    // importações sem ser lido pelo app. Não é o histórico de transações.
    try { localStorage.removeItem('quantum_ai_feedback_log'); } catch { /* armazenamento indisponível */ }
  }, []);

  return <SupabaseApp />;
}
