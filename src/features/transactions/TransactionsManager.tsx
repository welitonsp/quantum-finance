// src/features/transactions/TransactionsManager.tsx
// Motor de Gestão de Movimentações — Quantum Finance v2
// Thin orchestrator: holds state, delegates rendering to sub-components.
import { useState, useCallback, useEffect, useRef, useMemo } from 'react';
import { formatPercent } from '../../utils/formatters';
import toast from 'react-hot-toast';
import { AlertTriangle } from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import type { BulkUpdate } from '../../hooks/useTransactions';
import { useCategories } from '../../hooks/useCategories';
import { useAccounts } from '../../hooks/useAccounts';
import { transactionRepo } from '../../shared/services/transactionRepo';
import AuditTimeline from '../../components/AuditTimeline';
import TransactionHistoryDrawer from '../../components/TransactionHistoryDrawer';
import InstallmentGroupDrawer from './components/InstallmentGroupDrawer';
import type { UserCategory } from '../../shared/schemas/categorySchemas';
import { categoriesForAnyDirection, categoryFitsType, categoryTypeLookup, directionOf, type Direction } from '../../utils/categoryDirection';
import { useVirtualizer } from '@tanstack/react-virtual';
import {
  getUserFriendlyErrorMessage,
  logSanitizedFirebaseError,
} from '../../shared/lib/firebaseErrorHandling';
// Re-export para compatibilidade com testes que importam deste módulo
export { calculateTransactionTotals } from './transactionGroupUtils';
import { useSubscriptionAlerts } from '../../hooks/useSubscriptionAlerts';
import {
  describeFilters, useTransactionFilters, whereAccount, whereCard,
} from './hooks/useTransactionFilters';
import type { WhereOption } from './components/TransactionToolbar';
import { cardPeople } from '../../lib/cardPeople';
import { CardPeopleContext, TransactionNamesContext } from './components/TransactionRow';
import { useTransactionSelection } from './hooks/useTransactionSelection';
import { TransactionToolbar } from './components/TransactionToolbar';
import { FullHistorySearch, type FullHistorySearchHandle } from './components/FullHistorySearch';
import { SavedFilters } from './components/SavedFilters';
import { ToastWithAction } from './components/ToastWithAction';
import { useSavedFilters } from './savedFiltersStore';
import { savedIdsOf } from '../../shared/lib/partialBatch';
import { trackBulkUndoToast } from '../../hooks/bulkUndoToast';
import { TransactionSelectionBar } from './components/TransactionSelectionBar';
import { TransactionSummary, totalsText } from './components/TransactionSummary';
import { TransactionBulkActions } from './components/TransactionBulkActions';
import type { Debt } from '../../hooks/useDebts';
import { linkPaymentsAndNotify, type DebtLinkReceipt } from '../debts/DebtLinkField';
import { asDebtPayment } from '../debts/debtLinks';
import { TransactionList } from './components/TransactionList';


interface Props {
  transactions?: Transaction[];
  loading: boolean;
  onEdit: (tx: Transaction) => void;
  onDeleteRequest: (tx: Transaction) => void;
  onBatchDelete: (ids: string[]) => Promise<void>;
  onBulkUpdate?: ((ids: string[], updates: BulkUpdate) => Promise<readonly string[] | void>) | undefined;
  isBulkUpdating?: boolean | undefined;
  undoLastBulkUpdate?: (() => Promise<readonly string[] | void>) | undefined;
  isUndoing?: boolean | undefined;
  hasUndoSnapshot?: boolean | undefined;
  clearBulkSnapshot?: (() => void) | undefined;
  /** UID do utilizador autenticado. */
  uid?: string;
  categories?: UserCategory[];
  // ── Paginação ────────────────────────────────────────────────────────────
  hasMoreTransactions?: boolean;
  isLoadingMore?: boolean;
  loadedCount?: number;
  loadMoreTransactions?: () => Promise<void>;
  // ── Busca server-side ────────────────────────────────────────────────────
  serverCategoryFilter?: string;
  onServerCategoryFilter?: (cat: string) => void;
  // ── Nova transação ───────────────────────────────────────────────────────
  onAddNew?: () => void;
  /** MOV01: período da tela (mês do topo, ano, intervalo) aplicado ao histórico completo. */
  fullHistoryScope?: (tx: Transaction) => boolean;
  /**
   * Lançamentos carregados que ficam fora do período da tela (ex.: outros meses
   * quando a tela está no mês do topo). Com um filtro da lista ativo, a tela
   * avisa quantos deles o mesmo filtro encontraria e oferece ver todo o período.
   */
  outsidePeriod?: { label: string; transactions: Transaction[]; onShowAll: () => void };
  /** Tudo o que já foi carregado, em qualquer período: é daqui que sai o nome de cada final de cartão. */
  loadedTransactions?: Transaction[];
  /** Identifica o período da tela. Quando muda, a seleção é descartada. */
  scopeKey?: string;
  // ── Recorrentes (para alertas de assinaturas) ────────────────────────────
  /** Dívidas que os lançamentos selecionados podem abater. */
  debts?: readonly Debt[];
  recurringTasks?: import('../../shared/types/transaction').RecurringTask[];
  /** Cartões do usuário: nomes para o filtro "Onde" e o selo de cada linha. */
  cards?: ReadonlyArray<{ id: string; name: string }>;
}

// Lista fixa: um `[]` novo a cada render refaria os nomes sem necessidade.
const NO_CARDS: ReadonlyArray<{ id: string; name: string }> = [];

/** Prazo do «Desfazer» de uma mudança em lote. */
const UNDO_MS = 10_000;

// ─── Componente Principal ─────────────────────────────────────────────────────
export default function TransactionsManager({
  transactions = [],
  loading,
  onEdit,
  onDeleteRequest,
  onBatchDelete,
  onBulkUpdate,
  debts,
  isBulkUpdating = false,
  undoLastBulkUpdate,
  isUndoing = false,
  clearBulkSnapshot,
  uid,
  categories: providedCategories,
  hasMoreTransactions = false,
  isLoadingMore = false,
  loadedCount,
  loadMoreTransactions,
  serverCategoryFilter = '',
  onServerCategoryFilter,
  onAddNew,
  recurringTasks = [],
  fullHistoryScope,
  outsidePeriod,
  loadedTransactions,
  scopeKey = '',
  cards = NO_CARDS,
}: Props) {
  const effectiveUid = uid ?? '';
  const { categories: loadedCategories } = useCategories(providedCategories ? '' : effectiveUid);
  const categories = providedCategories ?? loadedCategories;
  const { accounts } = useAccounts(effectiveUid);
  const accountNames = useMemo(() => new Map(accounts.map((a) => [a.id, a.name])), [accounts]);
  const cardNames = useMemo(() => new Map(cards.map((c) => [c.id, c.name])), [cards]);
  // MOV03: a busca também encontra lançamentos pelo nome da conta e do cartão.
  // Os mesmos nomes dão o filtro "Onde" e o selo de conta ou cartão em cada linha.
  const searchNames = useMemo(() => ({ accounts: accountNames, cards: cardNames }), [accountNames, cardNames]);
  const whereOptions = useMemo<WhereOption[]>(() => [
    ...accounts
      .filter(a => a.type !== 'cartao')
      .map(a => ({ value: whereAccount(a.id), label: a.name, group: 'Contas' as const })),
    ...cards.map(c => ({ value: whereCard(c.id), label: c.name, group: 'Cartões' as const })),
  ], [accounts, cards]);

  // ── Alertas de assinaturas ────────────────────────────────────────────────
  const subscriptionAlerts = useSubscriptionAlerts(recurringTasks, transactions);

  // ── Estado de UI (painéis) ────────────────────────────────────────────────
  const [filtersOpen,   setFiltersOpen]   = useState(false);
  const [auditOpen,     setAuditOpen]     = useState(false);
  const [historyTx,     setHistoryTx]     = useState<Transaction | null>(null);
  const [installmentTx, setInstallmentTx] = useState<Transaction | null>(null);
  const [reportPickerOpen, setReportPickerOpen] = useState(false);
  const [reportYear,  setReportYear]  = useState(() => new Date().getFullYear());
  const [reportMonth, setReportMonth] = useState(() => new Date().getMonth() + 1);

  const searchRef    = useRef<HTMLInputElement>(null);
  const undoTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const fullHistorySearch = useRef<FullHistorySearchHandle>(null);
  const listRef      = useRef<HTMLDivElement>(null);

  const isServerCategoryActive = serverCategoryFilter.trim().length > 0;

  const allPeople = useMemo(() => cardPeople(loadedTransactions ?? transactions), [loadedTransactions, transactions]);

  // ── Filtros e dados derivados (hook extraído) ─────────────────────────────
  const {
    search,    setSearch,
    filterType,  setFilterType,
    filterCat,   setFilterCat,
    sortBy,      setSortBy,
    groupBy,     setGroupBy,
    dateFrom,    setDateFrom,
    dateTo,      setDateTo,
    valueMin,    setValueMin,
    valueMax,    setValueMax,
    filterOrigin,  setFilterOrigin,
    filterReconciliationStatus, setFilterReconciliationStatus,
    filterRisk, setFilterRisk,
    filterWhere, setFilterWhere,
    people, filterPerson, setFilterPerson, filterPayWay, setFilterPayWay,
    categoryOptions,
    filtered,
    groups,
    stats,
    virtualRowEntries,
    useVirtualList,
    catCounts,
    shouldShowDateScopeNotice,
    activeFilters,
    clearAllFilters,
    filterTransactions,
    invalid,
    snapshot,
    applySnapshot,
  } = useTransactionFilters(transactions, categories, searchNames, undefined, allPeople);

  // MOV01: exportação completa = histórico inteiro com o mesmo filtro da tela,
  // inclusive a categoria aplicada no servidor (nunca itens de outro filtro).
  const filterFullHistory = useCallback((all: Transaction[]) => {
    const category = serverCategoryFilter.trim();
    const inPeriod = fullHistoryScope ? all.filter(fullHistoryScope) : all;
    return filterTransactions(category ? inPeriod.filter(tx => tx.category === category) : inPeriod);
  }, [filterTransactions, serverCategoryFilter, fullHistoryScope]);

  const { saved: savedFilters, save: saveFilter, remove: removeSavedFilter } = useSavedFilters(effectiveUid);
  const savedWithLabels = savedFilters.map(item => ({
    ...item, label: describeFilters(item.filters, searchNames, people).map(f => f.label).join(' · '),
  }));
  const currentFilter = activeFilters.length > 0 && !invalid
    ? { label: activeFilters.map(f => f.label).join(' · '), filters: snapshot }
    : null;

  // MOV03 lote 2: busca no histórico inteiro sob demanda — mesmo filtro, sem o
  // período da tela, com a categoria aplicada no servidor quando houver.
  const filterWholeHistory = useCallback((all: Transaction[]) => {
    const category = serverCategoryFilter.trim();
    return filterTransactions(category ? all.filter(tx => tx.category === category) : all);
  }, [filterTransactions, serverCategoryFilter]);
  const loadWholeHistory = useCallback(
    () => transactionRepo.getTransactions(effectiveUid),
    [effectiveUid],
  );

  // O filtro da lista só olha o período da tela. Quando ele não acha nada ali
  // (ou acha pouco), conta quantos lançamentos de fora do período ele acharia.
  const outsideResults = useMemo(
    () => (outsidePeriod && activeFilters.length > 0
      ? filterTransactions(outsidePeriod.transactions)
      : []),
    [outsidePeriod, activeFilters.length, filterTransactions],
  );
  const outsideMatches = outsideResults.length;

  // ── Seleção e ações em lote (hook extraído) ───────────────────────────────
  const {
    selected: selectedIds, setSelected,
    batchAction,   setBatchAction,
    newCat,        setNewCat,
    confirmDelete, setConfirmDelete,
    toggleOne, selectAll, clearSelected, cancelBatch,
    selectByType, selectByCategory, selectAllTransactions,
    allFilteredSelected, allTransactionsSelected: allLoadedSelected,
  } = useTransactionSelection(transactions, filtered, categoryOptions);

  const searching = search.trim().length > 0;
  // Só vale o que está no conjunto da tela. Um lançamento de outro mês, ou que
  // saiu da lista numa recarga, nunca chega a apagar ou re-categorizar.
  const selected = useMemo(
    () => new Set((searching ? filtered : transactions).filter(tx => selectedIds.has(tx.id)).map(tx => tx.id)),
    [filtered, transactions, searching, selectedIds],
  );

  // Trava por tipo no lote: entradas só recebem categoria de receita, saídas só de
  // despesa. Seleção com os dois lados mostra todas, e a escolhida só entra nos
  // lançamentos do tipo dela (`bulkTargetIds`).
  const bulkDirections = useMemo(() => {
    const directions = new Set<Direction>();
    for (const tx of transactions) if (selected.has(tx.id)) directions.add(directionOf(tx.type));
    return directions;
  }, [transactions, selected]);
  const bulkCategoryOptions = useMemo(
    () => categoriesForAnyDirection(categories, bulkDirections).map(category => category.name),
    [categories, bulkDirections],
  );
  /** Os que recebem a categoria e os que ficam de fora por serem do outro tipo. */
  const { bulkTargetIds, bulkSkippedIds, bulkTargetDirection } = useMemo(() => {
    const typeOf = categoryTypeLookup(categories);
    const skipped = new Set(transactions
      .filter(tx => selected.has(tx.id) && !categoryFitsType(newCat, tx.type, typeOf))
      .map(tx => tx.id));
    const categoryType = typeOf(newCat);
    return {
      bulkTargetIds: Array.from(selected).filter(id => !skipped.has(id)),
      bulkSkippedIds: skipped,
      bulkTargetDirection: skipped.size > 0 && categoryType !== undefined && categoryType !== 'ambos' ? categoryType : null,
    };
  }, [transactions, selected, categories, newCat]);
  // Ao re-categorizar, a pessoa pode dizer que as saídas pagaram uma dívida.
  const [bulkDebtId, setBulkDebtId] = useState('');
  // Fechou o painel: a próxima seleção não herda a dívida escolhida.
  useEffect(() => { if (batchAction !== 'recategorize') setBulkDebtId(''); }, [batchAction]);
  const bulkPayments = useMemo(() => {
    if (!debts?.length || batchAction !== 'recategorize') return [];
    const ids = new Set(bulkTargetIds);
    return transactions.flatMap(tx => (ids.has(tx.id) ? asDebtPayment(tx) ?? [] : []));
  }, [debts, batchAction, bulkTargetIds, transactions]);
  const allTransactionsSelected = !searching && allLoadedSelected;
  const someSelected = selected.size > 0 && !allFilteredSelected;
  const handleSearchChange = (value: string) => {
    // Não mantenha na seleção itens marcados antes de trocar o texto da busca.
    clearSelected();
    setSearch(value);
  };

  // Limpa timer de undo ao desmontar (evita clearBulkSnapshot em componente morto)
  useEffect(() => () => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
  }, []);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (e.altKey && e.key?.toLowerCase() === 'f') {
        e.preventDefault();
        searchRef.current?.focus();
      }
      if (e.key === 'Escape' && !auditOpen && historyTx === null) {
        cancelBatch();
      }
      // Shortcut N = nova transação (apenas quando foco não está em campo de texto)
      if (
        e.key === 'n' &&
        !e.altKey && !e.ctrlKey && !e.metaKey &&
        onAddNew &&
        document.activeElement?.tagName !== 'INPUT' &&
        document.activeElement?.tagName !== 'TEXTAREA' &&
        document.activeElement?.tagName !== 'SELECT' &&
        !(document.activeElement as HTMLElement | null)?.isContentEditable
      ) {
        e.preventDefault();
        onAddNew();
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [auditOpen, historyTx, cancelBatch, onAddNew]);

  // Sincroniza newCat com as categorias que servem para a seleção
  useEffect(() => {
    if (bulkCategoryOptions.length > 0 && !bulkCategoryOptions.includes(newCat)) {
      setNewCat(bulkCategoryOptions[0]!);
    }
  }, [bulkCategoryOptions, newCat, setNewCat]);

  // Mudou o filtro, o período ou a conta: a seleção e a confirmação aberta caem juntas.
  useEffect(() => {
    clearSelected();
  }, [clearSelected, scopeKey, effectiveUid, serverCategoryFilter, search, filterType, filterCat, dateFrom, dateTo, valueMin, valueMax, filterOrigin, filterReconciliationStatus, filterRisk, filterWhere, filterPerson, filterPayWay]);

  // Cada linha tem a chave do lançamento, não a da posição: ao filtrar ou excluir, a
  // altura medida e os detalhes abertos continuam no lançamento certo.
  const getItemKey = useCallback((i: number) => {
    const entry = virtualRowEntries[i];
    if (!entry) return i;
    return entry.kind === 'row' ? `tx:${entry.tx.id}` : `group:${groupBy}:${entry.group.key}`;
  }, [virtualRowEntries, groupBy]);
  // eslint-disable-next-line react-hooks/incompatible-library
  const rowVirtualizer = useVirtualizer({
    count: virtualRowEntries.length,
    getScrollElement: () => listRef.current,
    estimateSize: (i) => (virtualRowEntries[i]?.kind === 'header' ? 48 : 80),
    overscan: 10,
    getItemKey,
  });

  const handleBatchDelete = useCallback(async () => {
    const ids = Array.from(selected);
    if (!ids.length) return;
    try {
      await onBatchDelete(ids);
      clearSelected();
      setConfirmDelete(false);
    } catch (error) {
      logSanitizedFirebaseError('transaction_delete_batch', error);
      toast.error(getUserFriendlyErrorMessage(error, 'transaction_delete_batch'));
    }
  }, [selected, onBatchDelete, clearSelected]);

  /** Depois do prazo do aviso, a última mudança em lote deixa de poder ser desfeita. */
  const keepUndoFor = useCallback((ms: number) => {
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = setTimeout(() => {
      clearBulkSnapshot?.();
      undoTimerRef.current = null;
    }, ms);
  }, [clearBulkSnapshot]);

  /** Desfaz a categoria. O abatimento na dívida é outra gravação e só volta se a pessoa pedir. */
  const undoRecategorize = useCallback(async (total: number, linking: Promise<DebtLinkReceipt | null> | null) => {
    if (!undoLastBulkUpdate) return;
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    const undoId = toast.loading('A desfazer alterações...');
    let kept = 0;
    try {
      kept = (await undoLastBulkUpdate())?.length ?? 0;
    } catch (error) {
      logSanitizedFirebaseError('transaction_bulk_undo', error);
      const undone = savedIdsOf(error).length;
      const left = total - undone;
      toast.dismiss(undoId);
      trackBulkUndoToast(toast(t => (
        <ToastWithAction
          warning
          text={undone > 0
            ? `A categoria voltou em ${undone} de ${total} lançamentos.`
            : 'Não foi possível desfazer agora. Os lançamentos continuam com a categoria nova.'}
          action="Tentar de novo"
          onAction={() => { toast.dismiss(t.id); void undoRecategorizeRef.current(left, linking); }}
        />
      ), { duration: UNDO_MS }));
      keepUndoFor(UNDO_MS);
      return;
    }
    const back = total - kept;
    const keptText = kept === 0 ? ''
      : kept === 1 ? ' 1 mudou depois ou foi excluído e ficou como está.' : ` ${kept} mudaram depois ou foram excluídos e ficaram como estão.`;
    const receipt = await linking;
    if (!receipt?.isOpen()) {
      if (back <= 0) toast('Nada foi desfeito: os lançamentos mudaram depois ou foram excluídos.', { id: undoId });
      else toast.success(kept === 0 ? 'Alterações desfeitas.' : `A categoria voltou em ${back} de ${total} lançamentos.${keptText}`, { id: undoId });
      return;
    }
    receipt.dismissNotice();
    toast.dismiss(undoId);
    toast(t => (
      <ToastWithAction
        warning
        text={kept === 0
          ? `A categoria voltou. O pagamento continua abatido em ${receipt.debtName}.`
          : `A categoria voltou em ${Math.max(back, 0)} de ${total} lançamentos.${keptText} O pagamento continua abatido em ${receipt.debtName}.`}
        action="Desfazer na dívida"
        onAction={() => { toast.dismiss(t.id); void receipt.undo(); }}
      />
    ), { duration: 15_000 });
  }, [undoLastBulkUpdate, keepUndoFor]);
  const undoRecategorizeRef = useRef(undoRecategorize);
  useEffect(() => { undoRecategorizeRef.current = undoRecategorize; }, [undoRecategorize]);

  const offerUndo = useCallback((text: React.ReactNode, total: number, linking: Promise<DebtLinkReceipt | null> | null, warning = false) => {
    trackBulkUndoToast(toast(t => (
      <ToastWithAction
        warning={warning}
        text={text}
        {...(undoLastBulkUpdate ? { action: 'DESFAZER', onAction: () => { toast.dismiss(t.id); void undoRecategorize(total, linking); } } : {})}
      />
    ), { duration: UNDO_MS }));
    keepUndoFor(UNDO_MS);
  }, [undoLastBulkUpdate, undoRecategorize, keepUndoFor]);

  const handleBatchRecategorize = useCallback(async () => {
    const ids = bulkTargetIds;
    if (!ids.length || !newCat || !onBulkUpdate) return;
    if (!bulkCategoryOptions.includes(newCat)) return;
    // O prazo de desfazer da mudança anterior não pode apagar o desta.
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    undoTimerRef.current = null;
    const loadingId = toast.loading(`A re-categorizar ${ids.length} transações...`);
    const debt = debts?.find(d => d.id === bulkDebtId);
    const paidDebt = !!debt && bulkPayments.length > 0;
    try {
      // Excluídos em outro lugar: o banco não mudou, então não contam nem abatem dívida.
      const gone = new Set(await onBulkUpdate(ids, { category: newCat }) ?? []);
      const changed = ids.length - gone.size;
      const payments = bulkPayments.filter(p => !gone.has(p.id));
      toast.dismiss(loadingId);
      const linking = debt && payments.length > 0 ? linkPaymentsAndNotify(effectiveUid, debt, payments) : null;
      setBulkDebtId('');
      offerUndo(
        <><strong>{changed}</strong> transações → <strong>{newCat}</strong>{gone.size > 0 && ` · ${gone.size === 1 ? '1 já tinha sido excluída' : `${gone.size} já tinham sido excluídas`}`}</>,
        changed, linking, gone.size > 0,
      );

      // O que não é do tipo da categoria continua selecionado, para receber a dele.
      if (bulkSkippedIds.size > 0) {
        setSelected(new Set(bulkSkippedIds));
      } else {
        clearSelected();
        setBatchAction(null);
      }
    } catch (error) {
      logSanitizedFirebaseError('transaction_bulk_update', error);
      const saved = new Set(savedIdsOf(error));
      if (saved.size === 0) {
        toast.error(getUserFriendlyErrorMessage(error, 'transaction_bulk_update'), { id: loadingId });
        return;
      }
      // Parou no meio: o que faltou segue marcado, e a dívida só muda com o lote inteiro.
      toast.dismiss(loadingId);
      offerUndo(
        `${newCat} entrou em ${saved.size} de ${ids.length} lançamentos. Os que faltaram seguem marcados.${paidDebt ? ' A dívida não mudou: ligue os pagamentos em Dívidas.' : ''}`,
        saved.size, null, true,
      );
      setBulkDebtId('');
      setSelected(new Set([...ids.filter(id => !saved.has(id)), ...bulkSkippedIds]));
    }
  }, [debts, bulkDebtId, bulkPayments, effectiveUid, bulkTargetIds, bulkSkippedIds, newCat, bulkCategoryOptions, onBulkUpdate, offerUndo, clearSelected, setSelected, setBatchAction]);

  // MOV03: com filtro ativo e mais histórico no servidor, a lista vazia também
  // oferece a busca no histórico completo (mesma busca do aviso acima).
  const canSearchFullHistory = !!(hasMoreTransactions && effectiveUid && activeFilters.length > 0 && !invalid);

  if (loading) return (
    <div role="status" aria-label="Carregando movimentações" className="flex flex-col p-4 gap-2">
      {[...Array(6)].map((_, i) => (
        <div key={i} className="animate-pulse flex items-center gap-3 px-4 py-3 border border-quantum-border rounded-xl bg-quantum-bgSecondary/50">
          <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/4" />
          <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/2" />
          <div className="h-4 bg-gray-200 dark:bg-gray-700 rounded w-1/6 ml-auto" />
        </div>
      ))}
    </div>
  );

  return (
    <div className="flex flex-col h-full">
      {/* Região única e sempre presente: o que aparece junto com o texto não é anunciado. */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {selected.size > 0
          ? `${selected.size} ${selected.size === 1 ? 'selecionada' : 'selecionadas'}`
          : activeFilters.length > 0 && !invalid && filtered.length > 0
            ? `${filtered.length} ${filtered.length === 1 ? 'lançamento encontrado' : 'lançamentos encontrados'}. ${totalsText(filtered)}`
            : ''}
      </p>

      {/* ═══ TOTAIS DO PERÍODO OU DO FILTRO ══════════════════════════════════ */}
      {/* Acima da busca: abaixo dela cairiam fora da tela no celular e no notebook. */}
      {!invalid && <TransactionSummary
        filtered={filtered}
        totals={stats}
        periodTransactions={transactions}
        isFiltered={activeFilters.length > 0}
        partial={hasMoreTransactions}
      />}

      {/* ═══ BARRA DE FILTROS ═══════════════════════════════════════════════ */}
      <TransactionToolbar
        localSearch={search}
        onSearchChange={handleSearchChange}
        filterType={filterType}
        setFilterType={setFilterType}
        filterReconciliationStatus={filterReconciliationStatus}
        setFilterReconciliationStatus={setFilterReconciliationStatus}
        filtersOpen={filtersOpen}
        setFiltersOpen={setFiltersOpen}
        filterCat={filterCat}
        setFilterCat={setFilterCat}
        filterOrigin={filterOrigin}
        setFilterOrigin={setFilterOrigin}
        sortBy={sortBy}
        setSortBy={setSortBy}
        groupBy={groupBy}
        setGroupBy={setGroupBy}
        dateFrom={dateFrom}
        setDateFrom={setDateFrom}
        dateTo={dateTo}
        setDateTo={setDateTo}
        valueMin={valueMin}
        setValueMin={setValueMin}
        valueMax={valueMax}
        setValueMax={setValueMax}
        categoryOptions={categoryOptions}
        categoryGroups={categories}
        catCounts={catCounts}
        filterRisk={filterRisk}
        setFilterRisk={setFilterRisk}
        filterWhere={filterWhere}
        setFilterWhere={setFilterWhere}
        whereOptions={whereOptions}
        people={people.people}
        filterPerson={filterPerson}
        setFilterPerson={setFilterPerson}
        filterPayWay={filterPayWay}
        setFilterPayWay={setFilterPayWay}
        serverCategoryFilter={serverCategoryFilter}
        onServerCategoryFilter={onServerCategoryFilter}
        activeFilters={activeFilters}
        clearAllFilters={clearAllFilters}
        shouldShowDateScopeNotice={shouldShowDateScopeNotice}
        onOpenAudit={() => setAuditOpen(true)}
        filtered={filtered}
        transactions={transactions}
        {...(effectiveUid ? { loadReportTransactions: () => transactionRepo.getTransactions(effectiveUid) } : {})}
        hasMoreTransactions={hasMoreTransactions}
        filterFullHistory={filterFullHistory}
        accountNames={accountNames}
        reportPickerOpen={reportPickerOpen}
        setReportPickerOpen={setReportPickerOpen}
        reportYear={reportYear}
        setReportYear={setReportYear}
        reportMonth={reportMonth}
        setReportMonth={setReportMonth}
        searchRef={searchRef}
        {...(invalid ? { invalidFilter: invalid } : {})}
      />

      <SavedFilters
        saved={savedWithLabels}
        current={currentFilter}
        onSave={() => { if (currentFilter) saveFilter(currentFilter.filters); }}
        onApply={f => applySnapshot(f.filters)}
        onRemove={removeSavedFilter}
      />

      {invalid && (
        <p role="alert" className="border-b border-quantum-border bg-quantum-red/10 px-4 py-2 text-xs text-quantum-red">
          {invalid}
        </p>
      )}

      {outsidePeriod && outsideMatches > 0 && (
        <div role="status" className="flex flex-wrap items-center gap-2 border-b border-quantum-border px-4 py-2 text-xs text-quantum-fgMuted">
          <p className="min-w-0 flex-1">
            {filtered.length === 0
              ? `Nada encontrado em ${outsidePeriod.label}. `
              : `Mostrando só ${outsidePeriod.label}. `}
            {outsideMatches === 1
              ? 'Há 1 lançamento com este filtro em outros meses.'
              : `Há ${outsideMatches} lançamentos com este filtro em outros meses.`}
            <span className="block text-sm font-medium text-quantum-fg">{totalsText(outsideResults)}</span>
          </p>
          <button
            type="button"
            onClick={outsidePeriod.onShowAll}
            className="min-h-11 rounded-lg border border-quantum-accent/40 px-3 py-1.5 text-xs font-medium text-quantum-fg hover:bg-quantum-accent/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
          >
            Procurar em todos os meses
          </button>
        </div>
      )}

      {canSearchFullHistory && (
        <FullHistorySearch
          ref={fullHistorySearch}
          loadAll={loadWholeHistory}
          applyFilter={filterWholeHistory}
          onEdit={onEdit}
          loadedCount={transactions.length}
          foundHere={filtered.length}
        />
      )}

      {searching && hasMoreTransactions && !effectiveUid && (
        <p role="status" className="border-b border-quantum-border px-4 py-2 text-xs text-quantum-fgMuted">
          {filtered.length > 0
            ? 'Busca nos lançamentos carregados. Carregue mais para procurar nas movimentações anteriores.'
            : `Nada encontrado nos ${transactions.length} lançamentos carregados. Carregue mais para procurar nas movimentações anteriores.`}
        </p>
      )}

      {/* ═══ SERVER CATEGORY BANNER ══════════════════════════════════════════ */}
      {isServerCategoryActive && (
        <div className="flex items-center gap-2 px-4 md:px-5 py-2 bg-blue-500/10 border-b border-blue-500/20 text-xs text-blue-400">
          <svg className="w-3.5 h-3.5 shrink-0" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/></svg>
          <span>Categoria no servidor: <strong>{serverCategoryFilter}</strong></span>
          <button
            onClick={() => onServerCategoryFilter?.('')}
            aria-label="Limpar filtro de categoria no servidor"
            className="ml-auto flex items-center gap-1 text-blue-400/70 hover:text-blue-400 transition-colors"
          >
            <svg className="w-3 h-3" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M18 6 6 18M6 6l12 12"/></svg> Limpar
          </button>
        </div>
      )}

      {/* ═══ SELEÇÃO ════════════════════════════════════════════════════════ */}
      <TransactionSelectionBar
        filtered={filtered}
        selected={selected}
        allFilteredSelected={allFilteredSelected}
        someSelected={someSelected}
        filterCat={filterCat}
        filterActive={activeFilters.length > 0}
        onSelectAll={selectAll}
        onClearSelected={clearSelected}
        onSelectByType={selectByType}
        onSelectByCategory={selectByCategory}
      />

      {/* ═══ BARRA DE AÇÕES EM LOTE ═════════════════════════════════════════ */}
      <TransactionBulkActions
        selected={selected}
        transactions={transactions}
        filtered={filtered}
        categoryOptions={bulkCategoryOptions}
        categoryGroups={categories}
        targetCount={bulkTargetIds.length}
        targetDirection={bulkTargetDirection}
        allFilteredSelected={allFilteredSelected}
        allTransactionsSelected={allTransactionsSelected}
        canExpandSelection={!searching}
        batchAction={batchAction}
        setBatchAction={setBatchAction}
        confirmDelete={confirmDelete}
        setConfirmDelete={setConfirmDelete}
        newCat={newCat}
        setNewCat={setNewCat}
        {...(debts ? { debts } : {})}
        payments={bulkPayments}
        debtId={bulkDebtId}
        setDebtId={setBulkDebtId}
        isBulkUpdating={isBulkUpdating}
        isUndoing={isUndoing}
        hasOnBulkUpdate={!!onBulkUpdate}
        onBatchDelete={handleBatchDelete}
        onClearSelected={clearSelected}
        onSelectAllTransactions={selectAllTransactions}
        onApplyRecategorize={() => void handleBatchRecategorize()}
      />

      {/* ═══ AUDIT TIMELINE DRAWER ═══════════════════════════════════════════ */}
      <AuditTimeline
        uid={effectiveUid}
        open={auditOpen}
        onClose={() => setAuditOpen(false)}
      />

      <TransactionHistoryDrawer
        uid={effectiveUid}
        isOpen={historyTx !== null}
        transaction={historyTx}
        onClose={() => setHistoryTx(null)}
      />

      {installmentTx?.installmentGroupId && (
        <InstallmentGroupDrawer
          uid={effectiveUid}
          groupId={installmentTx.installmentGroupId}
          onClose={() => setInstallmentTx(null)}
          onCanceled={() => setInstallmentTx(null)}
        />
      )}

      {/* ═══ ALERTAS DE ASSINATURAS ═════════════════════════════════════════ */}
      {subscriptionAlerts.length > 0 && (
        <div className="px-4 md:px-5 py-2 border-b border-quantum-border bg-amber-500/5 space-y-1">
          {subscriptionAlerts.slice(0, 3).map(alert => (
            <div key={alert.taskId} className="flex items-center gap-2 text-xs text-amber-400">
              <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              {alert.type === 'price_increase'
                ? `${alert.description}: aumento de ${formatPercent(alert.increasePercent, 1)} detectado`
                : `${alert.description}: sem cobrança há 2+ meses`}
            </div>
          ))}
          {subscriptionAlerts.length > 3 && (
            <p className="text-xs text-amber-400/70">+{subscriptionAlerts.length - 3} outros alertas</p>
          )}
        </div>
      )}

      {/* ═══ LISTA DE TRANSAÇÕES ════════════════════════════════════════════ */}
      <TransactionNamesContext.Provider value={searchNames}>
      <CardPeopleContext.Provider value={people}>
      <TransactionList
        filtered={filtered}
        groups={groups}
        activeFiltersCount={activeFilters.length}
        selected={selected}
        onToggle={toggleOne}
        onEdit={onEdit}
        onDeleteRequest={onDeleteRequest}
        onHistory={setHistoryTx}
        onInstallmentClick={setInstallmentTx}
        onClearAllFilters={clearAllFilters}
        useVirtualList={useVirtualList}
        listRef={listRef}
        rowVirtualizer={rowVirtualizer}
        virtualRowEntries={virtualRowEntries}
        hasMoreTransactions={hasMoreTransactions}
        isLoadingMore={isLoadingMore}
        loadedCount={loadedCount}
        onLoadMore={loadMoreTransactions ?? (() => Promise.resolve())}
        {...(canSearchFullHistory ? { onSearchFullHistory: () => fullHistorySearch.current?.run() } : {})}
      />
      </CardPeopleContext.Provider>
      </TransactionNamesContext.Provider>
    </div>
  );
}
