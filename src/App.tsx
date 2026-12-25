import { useEffect, useLayoutEffect, useRef, useState, lazy, Suspense, useCallback, useMemo } from 'react';
import { auth } from './shared/api/firebase/index';
import { onAuthStateChanged, GoogleAuthProvider, signInWithPopup, signOut, signInAnonymously } from 'firebase/auth';
import type { DashboardView } from './components/DashboardContent';
import type { GovernanceView } from './features/governance/GovernancePage';
import type { MultiFactorError, User } from 'firebase/auth';
import { isMfaRequiredError, resolveTotpSignIn } from './shared/lib/mfa';
import { appUserFromFirebase, type AppUser } from './shared/auth/appUser';
import { BrainCircuit, AlertTriangle, Loader2, X } from 'lucide-react';
import toast, { Toaster } from 'react-hot-toast';

import { useTheme } from './contexts/ThemeContext';
import { PrivateMoneyWorkspace, privateMoneyWorkspaceTitle } from './components/PrivateMoneyWorkspace';
import { usePrivacy } from './contexts/PrivacyContext';
import { NavigationProvider, useNavigation } from './contexts/NavigationContext';
import { useTransactions } from './hooks/useTransactions';
import { useAutoLoadFullHistory, isAutoLoadPausedForE2E } from './hooks/useAutoLoadFullHistory';
import { onlyReserveAccounts, reserveCents, useSpendingPower } from './hooks/useSpendingPower';
import { useFinancialData } from './hooks/useFinancialData';
import { DATA_BACKEND } from './shared/config/backend';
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
import type { CardDebtsStatus } from './features/debts/CardDebtsSection';
import { cardsWithConfirmedPayments } from './features/debts/cardDebts';
import { useAiConsent } from './hooks/useAiConsent';
import { logSanitizedFirebaseError } from './shared/lib/firebaseErrorHandling';
import { toCentavos as toBalanceCents } from './shared/schemas/financialSchemas';
import type { Centavos } from './shared/types/money';

import Sidebar from './components/Sidebar';
import Header from './components/Header';
import { AppShell } from './shared/components/layout/AppShell';
import { MobileBottomNav } from './shared/components/layout/MobileBottomNav';
import { TopTabs } from './shared/components/layout/TopTabs';
import { useDialogFocus } from './shared/lib/useDialogFocus';
import { ProjectionSwitch } from './features/simulation/ProjectionSwitch';
import { PAGE_NAMES } from './shared/config/pageNames';
import { LoadingPage } from './shared/components/ui';
import OfflineIndicator from './shared/components/OfflineIndicator';
import LoginScreen from './components/LoginScreen';
import DashboardContent from './components/DashboardContent';
import { getDashboardCommitmentsCoverage } from './components/dashboard/dashboardCommitmentsCoverage';
import TransactionForm from './features/transactions/TransactionForm';
import RuleFromEditPrompt, { type RuleFromEditChoice } from './features/transactions/RuleFromEditPrompt';
import type { CategoryChange } from './features/transactions/cards/ChangeCategorySheet';
import { ruleOfferFromEdit, type RuleOffer } from './features/transactions/ruleFromEdit';
import { CHAT_NOTICE_HEIGHT, CHAT_PANEL_POSITION } from './features/ai-chat/chatPanelLayout';
import { ConversationMemory } from './features/ai-chat/ConversationMemory';
import { OnboardingWizard } from './components/onboarding/OnboardingWizard';
import { AiConsentGate } from './components/AiConsentGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import type { Transaction } from './shared/types/transaction';
import type { SettingsSectionId } from './components/CategorySettings';

// Keep navigation outside the lazy content boundary so loading another tab
// does not hide the focused tab or prevent switching again.
const tab = (id: keyof typeof PAGE_NAMES) => ({ id: id as string, label: PAGE_NAMES[id] as string });
const WORKSPACE_TABS = [
  // Hoje em páginas (pedido do owner, 22/12/2026): cada parte é uma tela com endereço próprio.
  [
    { id: 'dashboard', label: 'Resumo' },
    { id: 'hoje-metas', label: 'Metas' },
    { id: 'hoje-saude', label: 'Saúde' },
    { id: 'hoje-projecoes', label: 'Projeções' },
  ],
  [
    tab('history'),    tab('accounts'), tab('cards'),
    // Uma tela só para contas e despesas fixas (decisão do owner, 23/12/2026).
    tab(DATA_BACKEND === 'supabase' ? 'contas-a-pagar' : 'recurring'),
  ],
  [
    tab('copilot'), tab('quantum'), tab('anti-tarifa'),
  ],
  [
    tab('reports'), tab('timeline'), tab('calendar'),
  ],
  ...(DATA_BACKEND === 'supabase' ? [[tab('patrimonio'), tab('investimentos')]] : []),
  // Imposto de Renda vive dentro de Remuneração (decisão do owner, 16/12/2026).
  [
    tab('remuneracao'), tab('remuneracao-anual'), tab('ir'),
  ],
  [
    tab('planning'), tab('debts'), tab('gemelo'), tab('purchase-simulator'),
  ],
  [
    { id: 'cofre', label: 'Proteção' },
    { id: 'cofre-ia', label: 'Inteligência artificial' },
    { id: 'cofre-privacidade', label: 'Privacidade e meus dados' },
    tab('shared-finance'),
  ],
];

const HOJE_VIEWS: Partial<Record<string, DashboardView>> = {
  dashboard: 'resumo', 'hoje-metas': 'metas', 'hoje-saude': 'saude', 'hoje-projecoes': 'projecoes',
};
const GOVERNANCE_VIEWS: Partial<Record<string, GovernanceView>> = {
  cofre: 'protecao', 'cofre-ia': 'ia', 'cofre-privacidade': 'privacidade',
};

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
const RecurringManager  = lazy(() => import('./components/RecurringManager'));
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

// ─── Safe storage helpers ─────────────────────────────────────────────────────
function safeStorageGet<T>(key: string, defaultVal: T): T {
  try {
    const item = localStorage.getItem(key);
    return item !== null ? (JSON.parse(item) as T) : defaultVal;
  } catch { return defaultVal; }
}
function safeStorageSet(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* silently fail */ }
}

// ─── ConfirmDeleteModal ───────────────────────────────────────────────────────
interface ConfirmDeleteModalProps {
  transaction: Transaction | null;
  onCancel:    () => void;
  onConfirm:   () => void;
}
const ConfirmDeleteModal = ({ transaction, onCancel, onConfirm }: ConfirmDeleteModalProps) => {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef, transaction !== null);
  useEffect(() => { if (transaction) cancelRef.current?.focus(); }, [transaction]);
  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [transaction, onCancel]);
  if (!transaction) return null;
  return (
    <div ref={panelRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title" aria-describedby="confirm-delete-text" className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-quantum-card w-full max-w-md rounded-3xl p-6 shadow-2xl border border-quantum-border zoom-in-95">
        <div className="flex items-center gap-4 mb-4">
          <div className="p-3 bg-red-500/20 text-red-500 rounded-2xl"><AlertTriangle /></div>
          <div>
            <h2 id="confirm-delete-title" className="text-lg font-semibold text-quantum-fg">Apagar registro?</h2>
            <p className="text-sm text-quantum-fgMuted">Esta ação não pode ser desfeita.</p>
          </div>
        </div>
        <div id="confirm-delete-text" className="bg-quantum-bg p-3 rounded-xl mb-6 border border-quantum-border">
          <p className="text-sm font-semibold truncate text-quantum-fg">"{transaction.description}"</p>
        </div>
        <div className="flex justify-end gap-3">
          <button ref={cancelRef} onClick={onCancel} className="px-5 py-2.5 rounded-xl font-semibold text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors">Cancelar</button>
          <button onClick={onConfirm} className="px-5 py-2.5 rounded-xl font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-lg shadow-red-500/20">Apagar</button>
        </div>
      </div>
    </div>
  );
};

// ─── Page → label do grupo da sidebar ─────────────────────────────────────────
// Cada página herda o rótulo do seu grupo de navegação; usado no fallback do
// ErrorBoundary de conteúdo ("Anomalia em {label}").
const PAGE_GROUP_LABELS: Record<string, string> = {
  history: 'Movimentações', accounts: 'Movimentações', cards: 'Movimentações', recurring: 'Movimentações', 'contas-a-pagar': 'Movimentações',
  copilot: 'IA', quantum: 'IA', 'anti-tarifa': 'IA',
  reports: 'Análises', timeline: 'Análises', calendar: 'Análises',
  planning: 'Planejamento', debts: 'Planejamento', simulation: 'Planejamento', gemelo: 'Planejamento', 'purchase-simulator': 'Planejamento',
  cofre: 'Governança', 'cofre-ia': 'Governança', 'cofre-privacidade': 'Governança', 'shared-finance': 'Governança',
  shopping: 'Compras',
  patrimonio: 'Patrimônio', investimentos: 'Patrimônio',
  remuneracao: 'Remuneração', 'remuneracao-anual': 'Remuneração', ir: 'Remuneração',
};
function pageGroupLabel(page: string): string {
  return PAGE_GROUP_LABELS[page] ?? 'Hoje';
}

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
  const hojeView = HOJE_VIEWS[renderedPage];
  const governanceView = GOVERNANCE_VIEWS[renderedPage];

  const safeUID = user.uid;
  // A meta legada não tem dono verificável; não a atribua à conta ativa.
  const monthlyGoalKey = `quantum_monthly_goal:${AUTH_PROVIDER}:${safeUID}`;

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
    hasMoreTransactions, isLoadingMore, loadedCount, loadMoreTransactions,
  } = useTransactions(safeUID, userCategoryRules);
  const { accounts, loadingAccounts, accountsLoadFailed, unassignedCashCents, cashPositionReady } =
    useAccounts(safeUID, DATA_BACKEND === 'supabase');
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
    loadMore: loadMoreTransactions,
  });
  const { recurringTasks, loading: recurringLoading, error: recurringError, readyForEstimates: recurringReady } = useRecurring(safeUID);
  // Espelho realtime do consentimento de IA (gate real é server-trusted, fail-closed).
  const { aiGranted: aiConsentGranted, loading: aiConsentLoading } = useAiConsent(safeUID);
  // totalFaturaCents: faturas abertas de cartões — passivo corrente para o net worth
  const { totalFaturaCents, cards: creditCards, loading: creditCardsLoading, readyForEstimates: creditCardsReady } =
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
    requiresFullCount: DATA_BACKEND === 'supabase',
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
    debtsReady: debtsError === null && (DATA_BACKEND !== 'supabase' || debtsReady === true),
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
      (totalFaturaCents + debtsRemainingCents) as Centavos, serverTotals, unassignedCashCents);
  const overallBalance = moduleBalances?.geral?.saldo;
  const simulationStartingBalanceCents =
    typeof overallBalance === 'number' && Number.isFinite(overallBalance)
      && (DATA_BACKEND !== 'supabase' || (activeModule === 'geral' && cashPositionReady === true))
      ? toBalanceCents(overallBalance)
      : null;

  // A consulta local do chat usa o mesmo motor e as mesmas coberturas do painel Hoje.
  // Usa o histórico inteiro, jamais o mês selecionado ou uma amostra enviada à IA.
  const spendingTxs = allTransactions.length > 0 ? allTransactions : displayedTransactions;
  const spendingCashBasis = unassignedCashCents !== undefined;
  const spendingPowerConfirmed = !isPrivacyMode
    && (accounts.length > 0 || spendingTxs.length > 0)
    && historyCoverage === 'complete'
    && simulationStartingBalanceCents !== null
    && dashboardCommitmentsCoverage.spendingCommitmentsStatus === 'ready'
    && (!spendingCashBasis || (!onlyReserveAccounts(accounts)
      && !hasUnconfirmedCurrentInvoiceTotal(creditCards, spendingTxs, invoiceReferenceDate)));
  const spendingPower = useSpendingPower({
    saldo: spendingPowerConfirmed && typeof overallBalance === 'number' ? overallBalance : 0,
    recurringTasks: spendingPowerConfirmed ? recurringTasks : [],
    cardInvoiceCents: spendingPowerConfirmed ? totalFaturaCents : 0 as Centavos,
    currentYYYYMM: invoiceReferenceDate.slice(0, 7),
    subtractCardInvoice: spendingCashBasis,
    reservedCents: spendingPowerConfirmed && spendingCashBasis ? reserveCents(accounts) : 0 as Centavos,
  });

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
  // Submódulo de Configurações a abrir (Governança leva direto a Categorias).
  const [settingsSection, setSettingsSection] = useState<SettingsSectionId | undefined>(undefined);
  const closeSettings = () => { setIsSettingsOpen(false); setSettingsSection(undefined); };

  // Depois de mudar a categoria de um lançamento, oferece uma regra para os
  // próximos com o mesmo texto (e, se a pessoa quiser, muda os parecidos).
  const [ruleOffer, setRuleOffer] = useState<RuleOffer | null>(null);
  const saveTransaction = useCallback(async (data: Partial<Transaction>) => {
    const previous = transactionToEdit;
    await handleSaveTransaction(data);
    if (previous) setRuleOffer(ruleOfferFromEdit(previous, data, categoryRules));
  }, [transactionToEdit, handleSaveTransaction, categoryRules]);
  const confirmRuleFromEdit = useCallback(async (choice: RuleFromEditChoice) => {
    if (!choice.ruleExists) await addRule(choice.keyword, choice.category);
    for (const ruleId of choice.replaceRuleIds) await removeRule(ruleId);
    if (choice.applyToIds.length > 0) {
      try {
        await bulkUpdateTransactions(choice.applyToIds, { category: choice.category });
      } catch (error) {
        logSanitizedFirebaseError('transaction_bulk_update', error);
        throw new Error('A regra foi criada, mas não deu para mudar os lançamentos antigos. Tente de novo pela seleção em lote.');
      }
      toast.success(choice.applyToIds.length === 1
        ? 'Regra criada e 1 lançamento antigo mudado.'
        : `Regra criada e ${choice.applyToIds.length} lançamentos antigos mudados.`);
    } else {
      toast.success('Regra criada. Vale para os próximos lançamentos.');
    }
  }, [addRule, removeRule, bulkUpdateTransactions]);

  // Troca de categoria na aba Gastos de Cartões. A regra só nasce se a pessoa marcar.
  const spendCategories = useMemo(() => categories
    .filter(c => c.isActive && c.type !== 'entrada' && c.name !== 'Pagamento de Fatura').map(c => c.name), [categories]);
  const changeCardCategory = useCallback(async ({ tx, ids, category, always }: CategoryChange) => {
    try {
      await bulkUpdateTransactions(ids, { category });
      const rule = always ? ruleOfferFromEdit(tx, { category }, categoryRules) : null;
      if (rule) {
        await addRule(rule.keyword, category);
        if (rule.replacesRule) await removeRule(rule.replacesRule.id);
      }
    } catch (error) {
      logSanitizedFirebaseError('transaction_bulk_update', error);
      throw error;
    }
    toast(t => (
      <span className="flex items-center gap-3 text-sm">
        {ids.length === 1 ? 'Compra' : `${ids.length} compras`} em {category}.{always ? ' Vale para as próximas.' : ''}
        <button type="button" className="min-h-11 font-semibold text-quantum-accent" onClick={() => {
          toast.dismiss(t.id);
          undoLastBulkUpdate()
            .then(() => toast.success(always ? 'Compras de volta à categoria anterior. A regra continua em Movimentações.' : 'Categoria anterior de volta.'))
            .catch((error: unknown) => {
              logSanitizedFirebaseError('transaction_bulk_undo', error);
              toast.error('Não foi possível desfazer. Tente de novo pela compra.');
            });
        }}>Desfazer</button>
      </span>
    ), { duration: 10_000 });
  }, [bulkUpdateTransactions, undoLastBulkUpdate, categoryRules, addRule, removeRule]);

  // As duas projeções dividem a aba do Gêmeo; a troca fica dentro da tela.
  const tabPage = currentPage === 'simulation' ? 'gemelo' : currentPage;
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
          />
        }
        header={
          <Header
            currentPage={currentPage}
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
            onNavigate={setCurrentPage}
            isMenuOpen={isMobileMenuOpen}
            onOpenMenu={() => setIsMobileMenuOpen(true)}
          />
        }
      >
        {pageTabs && <TopTabs tabs={pageTabs} activeTab={tabPage} onTabChange={setCurrentPage} />}
        {tabPage === 'gemelo' && !privateWorkspaceTitle && <ProjectionSwitch page={currentPage} onChange={setCurrentPage} />}
        <ErrorBoundary label={pageGroupLabel(currentPage)} resetKey={currentPage}>
          <Suspense fallback={<QuantumLoader />}>
                {hojeView && (
                  <DashboardContent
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
                    debtsRemainingCents={debtsRemainingCents}
                    assetsCents={assetsCents}
                    saldoIsCash={unassignedCashCents !== undefined}
                    cashForecastBalanceReady={DATA_BACKEND !== 'supabase'
                      || (activeModule === 'geral' && cashPositionReady === true)}
                    {...dashboardCommitmentsCoverage}
                    briefingAllowed={!isPrivacyMode && !aiConsentLoading && aiConsentGranted}
                    historyCoverage={historyCoverage}
                    historyLoadingMore={isLoadingMore}
                    onBatchImport={handleImport}
                    userRules={userCategoryRules}
                    onLoadMoreHistory={loadMoreTransactions}
                    monthlyTotalsStatus={
                      DATA_BACKEND === 'supabase' && (activeModule !== 'geral' || !serverTotals)
                        ? (transactions.length > 0 && !transactionsError ? 'partial' : 'unavailable')
                        : undefined
                    }
                  />
                )}
                {privateWorkspaceTitle && <PrivateMoneyWorkspace title={privateWorkspaceTitle} />}
                {(['history', 'accounts', 'cards', 'contas-a-pagar', 'recurring'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'accounts'  && (
                      <AccountsManager
                        uid={safeUID}
                        liabilitiesCoverage={accountsLiabilitiesCoverage}
                        cardInvoiceCents={totalFaturaCents}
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
                    {renderedPage === 'contas-a-pagar' && DATA_BACKEND === 'supabase' && (
                      <BillsPage uid={safeUID} accounts={accounts} creditCards={creditCards} transactions={allTransactions} onOpenCards={() => setCurrentPage('cards')} />
                    )}
                    {renderedPage === 'recurring' && <RecurringManager uid={safeUID} accounts={accounts} />}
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
                        categoryRules={categoryRules}
                        onAddRule={addRule}
                        onRemoveRule={removeRule}
                      />
                    )}
                  </>
                )}
                {(['copilot', 'quantum', 'anti-tarifa'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'copilot' ? (
                      <CopilotPage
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
                {(['reports', 'timeline', 'calendar'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'reports'  && !privateWorkspaceTitle && (
                      <ReportsContent
                        transactions={allTransactions}
                        accounts={accounts}
                        accountBalancesConfirmed={DATA_BACKEND !== 'supabase' || cashPositionReady === true}
                        categories={categories}
                        coverage={historyCoverage}
                        loadingMore={isLoadingMore}
                        onLoadMore={() => { void loadMoreTransactions(); }}
                      />
                    )}
                    {renderedPage === 'timeline' && (
                      <TimelinePage
                        uid={safeUID}
                        currentBalanceCents={toBalanceCents(moduleBalances?.geral?.saldo ?? 0) as Centavos}
                        cashBasis={DATA_BACKEND === 'supabase' && activeModule === 'geral'
                          && cashPositionReady === true && unassignedCashCents !== undefined}
                      />
                    )}
                    {renderedPage === 'calendar' && <CalendarPage uid={safeUID} />}
                  </>
                )}
                {(['planning', 'debts', 'simulation', 'gemelo', 'purchase-simulator'] as const).some(t => t === renderedPage) && (
                  <>
                    {renderedPage === 'planning'           && <PlanningPage uid={safeUID} />}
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
                              || (DATA_BACKEND === 'supabase' && (recurringReady !== true || debtsReady !== true)) ? 'unavailable'
                              : 'complete'
                        }
                        transactions={allTransactions}
                        startingBalanceCents={simulationStartingBalanceCents}
                        confirmedCashBasis={DATA_BACKEND === 'supabase' && activeModule === 'geral'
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
                        transactions={displayedTransactions}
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
                {renderedPage === 'shopping'   && <ShoppingPage uid={safeUID} transactions={allTransactions} historyComplete={historyCoverage === 'complete'} />}
                {renderedPage === 'remuneracao' && <RemuneracaoPage uid={safeUID} mode="monthly" />}
                {renderedPage === 'remuneracao-anual' && <RemuneracaoPage uid={safeUID} mode="annual" />}
                {renderedPage === 'ir'          && <IRPage key={safeUID} uid={safeUID} />}
                {renderedPage === 'patrimonio' && <PatrimonioPage uid={safeUID} cardInvoiceCents={totalFaturaCents} liabilitiesCoverage={accountsLiabilitiesCoverage} />}
                {renderedPage === 'investimentos' && DATA_BACKEND === 'supabase' && (
                  <InvestmentsPage uid={safeUID} transactions={allTransactions} historyCoverage={historyCoverage} onAddTransaction={add} />
                )}
                {(governanceView || renderedPage === 'shared-finance') && (
                  <>
                    {governanceView && <GovernancePage view={governanceView} uid={safeUID} onOpenCategories={() => { setSettingsSection('categorias'); setIsSettingsOpen(true); }} />}
                    {renderedPage === 'shared-finance' && (
                      <SharedFinancePage uid={safeUID} displayName={user?.displayName ?? 'Você'} {...(user?.email ? { email: user.email } : {})} />
                    )}
                  </>
                )}
          </Suspense>
        </ErrorBoundary>
      </AppShell>

      {/* No celular o acesso fica dentro de IA, sem botão flutuando sobre ações. */}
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
              onRecategorize={(ids, category) => bulkUpdateTransactions(ids, { category })}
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
// Provedor de login: Firebase (padrão) ou Supabase (migração), por variável de build.
// Migração em etapas: com 'supabase', o login já é Supabase, mas os hooks de dados e
// callables ainda são Firebase. Não ligar em produção antes da camada de dados migrar.
const AUTH_PROVIDER = import.meta.env.VITE_AUTH_PROVIDER === 'supabase' ? 'supabase' : 'firebase';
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

  return AUTH_PROVIDER === 'supabase' ? <SupabaseApp /> : <FirebaseApp />;
}

function FirebaseApp() {
  const [user,      setUser]      = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  // Sign-in interrompido por MFA (auth/multi-factor-auth-required): guarda o
  // erro original — o resolver TOTP precisa dele para concluir o login.
  const [mfaError,  setMfaError]  = useState<MultiFactorError | null>(null);
  // Visão do usuário independente do provedor (prepara a troca para o Supabase).
  const appUser = useMemo(() => (user ? appUserFromFirebase(user) : null), [user]);

  useEffect(() => {
    const originalWarn = console.warn;
    console.warn = (...args: unknown[]) => {
      if (typeof args[0] === 'string' && args[0].includes('The width(-1) and height(-1)')) return;
      originalWarn(...args);
    };
    return () => { console.warn = originalWarn; };
  }, []);

  useEffect(() => {
    return onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
      // Em modo emulador (E2E), faz login anônimo automático para não bloquear nos testes
      if (!u && import.meta.env.VITE_USE_EMULATOR === 'true') {
        void signInAnonymously(auth);
      }
    });
  }, []);

  const handleLogin = async () => {
    try {
      await signInWithPopup(auth, new GoogleAuthProvider());
      toast.success('Bem-vindo de volta.');
    } catch (error) {
      if (isMfaRequiredError(error)) {
        setMfaError(error);
        return;
      }
      logSanitizedFirebaseError('auth_login', error);
      const err = error as { code?: string };
      const msg = err.code === 'auth/popup-closed-by-user' ? 'Login cancelado.' : 'Falha ao autenticar.';
      toast.error(msg);
    }
  };

  // Conclui o login com o código TOTP; erro mantém o prompt aberto para nova tentativa.
  const handleMfaCode = async (code: string) => {
    if (!mfaError) return;
    try {
      await resolveTotpSignIn(auth, mfaError, code);
      setMfaError(null);
      toast.success('Bem-vindo de volta.');
    } catch (error) {
      logSanitizedFirebaseError('auth_mfa_resolve', error);
      toast.error('Código inválido ou expirado. Tente novamente.');
    }
  };

  const handleLogout = async () => {
    // Privacidade (F-10): descarta memória de conversa do chat ao sair.
    ConversationMemory.purgeAll();
    try { await signOut(auth); } catch { toast.error('Erro ao sair.'); }
  };

  if (!authReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-quantum-bg text-quantum-accent font-semibold animate-pulse">
        Abrindo o Quantum Finance...
      </div>
    );
  }
  if (!appUser) {
    return (
      <LoginScreen
        onLogin={handleLogin}
        mfaPending={mfaError !== null}
        onSubmitMfaCode={handleMfaCode}
        onCancelMfa={() => setMfaError(null)}
      />
    );
  }

  return (
    <NavigationProvider key={appUser.uid}>
      <ErrorBoundary label="Quantum Finance">
        <AuthenticatedApp user={appUser} handleLogout={handleLogout} />
      </ErrorBoundary>
    </NavigationProvider>
  );
}
