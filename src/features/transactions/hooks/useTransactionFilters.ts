// src/features/transactions/hooks/useTransactionFilters.ts
// Estado e lógica de filtragem, ordenação e agrupamento extraídos de TransactionsManager.
import { matches, parseSearch, readAmount, type Names, type Query } from '../movementSearch';
import { useState, useMemo, useCallback } from 'react';
import type { Transaction } from '../../../shared/types/transaction';
import type { UserCategory } from '../../../shared/schemas/categorySchemas';
import { fromCentavos } from '../../../shared/types/money';
import { annotateRiskScores } from '../../../utils/riskScore';
import {
  getTransactionAbsCentavos,
  isIncome as checkIncome,
  isExpense as checkExpense,
  isImportedUnreconciledTransaction,
} from '../../../utils/transactionUtils';
import { cardPeople, payWayOf, PAY_WAYS, type CardPeople, type PayWay } from '../../../lib/cardPeople';
import { formatCurrency }    from '../../../utils/formatters';
import { ALLOWED_CATEGORIES } from '../../../shared/schemas/financialSchemas';
import {
  calculateTransactionTotalsCents,
  buildTransactionGroup,
  hasCardPurchases,
  getDateLabel,
  getMonthLabel,
  type Group,
} from '../transactionGroupUtils';

// ─── Tipos públicos ───────────────────────────────────────────────────────────

export type SortBy                  = 'date_desc' | 'date_asc' | 'value_desc' | 'value_asc' | 'cat';
export type GroupByOption           = 'date' | 'month' | 'category' | 'none';
export type FilterType              = 'all' | 'entrada' | 'saida' | 'transferencia';
export type ReconciliationStatusFilter = 'all' | 'reconciled' | 'unreconciled';
export type RiskFilter = 'all' | 'elevated' | 'anomalous';

export type VirtualRowEntry =
  | { kind: 'header'; group: Group }
  | { kind: 'row';    tx:    Transaction };

export interface ActiveFilter { id: string; label: string; clear: () => void }

/** O que um filtro salvo guarda. Campo novo entra também em `savedFiltersStore.ts`. */
export interface FilterSnapshot {
  search: string;
  filterType: FilterType;
  filterCat: string;
  dateFrom: string;
  dateTo: string;
  valueMin: string;
  valueMax: string;
  filterOrigin: string;
  filterReconciliationStatus: ReconciliationStatusFilter;
  filterRisk: RiskFilter;
  /** "Onde": '' (tudo), `account:<id>` ou `card:<id>`. Opcional em filtros salvos antigos. */
  filterWhere?: string;
  /** Quem usou o cartão (id da pessoa) e como pagou. Opcionais em filtros salvos antigos. */
  filterPerson?: string;
  filterPayWay?: PayWay | '';
}

export const SOURCE_LABELS: Record<string, string> = {
  manual: 'Manual', csv: 'CSV', ofx: 'OFX', pdf: 'PDF',
};

export const RECONCILIATION_FILTER_LABELS: Record<ReconciliationStatusFilter, string> = {
  all:          'Todas',
  reconciled:   'Conciliadas',
  unreconciled: 'Importadas não conciliadas',
};

export const VIRTUAL_THRESHOLD = 100;

// ─── Helper local ─────────────────────────────────────────────────────────────

const fmtDateBR = (s: string) => s.split('-').reverse().join('/');

// ─── "Onde": conta ou cartão ──────────────────────────────────────────────────

/** Valor do filtro "Onde" para uma conta. */
export const whereAccount = (id: string): string => `account:${id}`;
/** Valor do filtro "Onde" para um cartão. */
export const whereCard = (id: string): string => `card:${id}`;

/**
 * O lançamento passa pela conta ou pelo cartão escolhido?
 * - Conta: lançamento da conta ou transferência que sai dela ou entra nela.
 *   O pagamento de fatura (conta + cartão) aparece na conta que pagou.
 * - Cartão: compras, estornos e pagamentos ligados ao cartão.
 * Valor vazio ou desconhecido não filtra nada.
 */
export function matchesWhere(tx: Transaction, where: string): boolean {
  if (!where) return true;
  if (where.startsWith('card:')) return tx.cardId === where.slice(5);
  if (where.startsWith('account:')) {
    const id = where.slice(8);
    return tx.accountId === id || tx.fromAccountId === id || tx.toAccountId === id;
  }
  return true;
}

/** Nome legível do filtro "Onde" (ex.: chip de filtro ativo). */
export function whereLabel(where: string, names: Names): string {
  if (where.startsWith('card:')) return `Cartão ${names.cards?.get(where.slice(5)) ?? ''}`.trim();
  if (where.startsWith('account:')) return `Conta ${names.accounts?.get(where.slice(8)) ?? ''}`.trim();
  return where;
}

type FilterId =
  | 'where' | 'person' | 'pay-way' | 'type' | 'cat' | 'search' | 'date-from' | 'date-to'
  | 'value-min' | 'value-max' | 'origin' | 'reconciliation' | 'risk';

/** O filtro em palavras, na ordem dos chips: vale para os chips e para os filtros salvos. */
export function describeFilters(f: FilterSnapshot, names: Names, people: CardPeople): { id: FilterId; label: string }[] {
  const items: { id: FilterId; label: string }[] = [];
  const add = (id: FilterId, label: string) => { items.push({ id, label }); };
  const min = readAmount(f.valueMin);
  const max = readAmount(f.valueMax);
  if (f.filterWhere) add('where', whereLabel(f.filterWhere, names));
  if (f.filterPerson) add('person', `Compras de ${people.people.find(p => p.id === f.filterPerson)?.label ?? 'outra pessoa'}`);
  if (f.filterPayWay) add('pay-way', `Como pagou: ${PAY_WAYS[f.filterPayWay].label}`);
  if (f.filterType !== 'all') add('type', f.filterType === 'entrada' ? '↑ Entradas' : f.filterType === 'saida' ? '↓ Saídas' : '↔ Transferências');
  if (f.filterCat) add('cat', f.filterCat);
  if (f.search.trim()) add('search', `"${f.search.trim()}"`);
  if (f.dateFrom) add('date-from', `A partir de ${fmtDateBR(f.dateFrom)}`);
  if (f.dateTo) add('date-to', `Até ${fmtDateBR(f.dateTo)}`);
  if (min !== null) add('value-min', `Mínimo ${formatCurrency(fromCentavos(min))}`);
  if (max !== null) add('value-max', `Máximo ${formatCurrency(fromCentavos(max))}`);
  if (f.filterOrigin) add('origin', `Origem: ${SOURCE_LABELS[f.filterOrigin] ?? f.filterOrigin}`);
  if (f.filterReconciliationStatus !== 'all') add('reconciliation', `Conciliação: ${RECONCILIATION_FILTER_LABELS[f.filterReconciliationStatus]}`);
  if (f.filterRisk !== 'all') add('risk', f.filterRisk === 'anomalous' ? '🔴 Anômalas' : '🟡 Elevadas+');
  return items;
}

// ─── Filtro puro (mesma regra para a tela e para a exportação completa) ───────
export interface TransactionFilterCriteria {
  query?: Query;
  names?: Names;
  invalid?: string;
  search: string;
  filterType: FilterType;
  filterCat: string;
  dateFrom: string;
  dateTo: string;
  minCents: number | null;
  maxCents: number | null;
  filterOrigin: string;
  filterReconciliationStatus: ReconciliationStatusFilter;
  filterRisk: RiskFilter;
  /** "Onde": '' (tudo), `account:<id>` ou `card:<id>`. */
  filterWhere?: string;
  people?: CardPeople;
  filterPerson?: string;
  filterPayWay?: PayWay | '';
  sortBy: SortBy;
}

/** Recebe a lista já anotada com risco (annotateRiskScores) e aplica filtros e ordenação. */
export function applyTransactionFilters(annotatedList: Transaction[], c: TransactionFilterCriteria): Transaction[] {
  let list = annotatedList;

  if (c.invalid) return [];
  if (c.search.trim()) {
    const q = c.query ?? parseSearch(c.search);
    const names = c.names ?? {};
    list = list.filter(tx => matches(tx, q, names));
  }
  if (c.filterType !== 'all') {
    list = list.filter(tx => {
      if (c.filterType === 'entrada')       return checkIncome(tx.type);
      if (c.filterType === 'saida')         return checkExpense(tx.type);
      if (c.filterType === 'transferencia') return tx.type === 'transferencia';
      return true;
    });
  }
  if (c.filterCat)         list = list.filter(tx => tx.category === c.filterCat);
  if (c.dateFrom)          list = list.filter(tx => (tx.date ?? '') >= c.dateFrom);
  if (c.dateTo)            list = list.filter(tx => (tx.date ?? '').slice(0, 10) <= c.dateTo);
  const { minCents, maxCents } = c;
  if (minCents !== null) list = list.filter(tx => getTransactionAbsCentavos(tx) >= minCents);
  if (maxCents !== null) list = list.filter(tx => getTransactionAbsCentavos(tx) <= maxCents);
  if (c.filterOrigin)      list = list.filter(tx => (tx.source ?? 'manual') === c.filterOrigin);
  if (c.filterWhere) {
    const where = c.filterWhere;
    list = list.filter(tx => matchesWhere(tx, where));
  }
  if (c.filterPerson)      list = list.filter(tx => c.people?.personOf(tx)?.id === c.filterPerson);
  if (c.filterPayWay)      list = list.filter(tx => payWayOf(tx) === c.filterPayWay);
  if (c.filterReconciliationStatus === 'reconciled') {
    list = list.filter(tx => tx.reconciliationStatus === 'reconciled');
  }
  if (c.filterReconciliationStatus === 'unreconciled') {
    list = list.filter(isImportedUnreconciledTransaction);
  }
  if (c.filterRisk === 'elevated')  list = list.filter(tx => tx.riskScore === 'elevated' || tx.riskScore === 'anomalous');
  if (c.filterRisk === 'anomalous') list = list.filter(tx => tx.riskScore === 'anomalous');

  return [...list].sort((a, b) => {
    if (c.sortBy === 'date_desc')  return (b.date ?? '').localeCompare(a.date ?? '');
    if (c.sortBy === 'date_asc')   return (a.date ?? '').localeCompare(b.date ?? '');
    if (c.sortBy === 'value_desc') return getTransactionAbsCentavos(b) - getTransactionAbsCentavos(a);
    if (c.sortBy === 'value_asc')  return getTransactionAbsCentavos(a) - getTransactionAbsCentavos(b);
    if (c.sortBy === 'cat')        return (a.category ?? '').localeCompare(b.category ?? '');
    return 0;
  });
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

// Objeto fixo: um `{}` novo a cada render refaria o filtro sem necessidade.
const NO_NAMES: Names = {};

export function useTransactionFilters(
  transactions: Transaction[],
  categories:   UserCategory[],
  names: Names = NO_NAMES,
  control?: { text: string; change: (s: string) => void; query: Query },
  /** Pessoas dos cartões em todos os períodos: a escolha não some ao trocar o mês. */
  providedPeople?: CardPeople,
) {
  // ── Estado de filtros ──────────────────────────────────────────────────────
  const [local, setLocal] = useState('');
  const search = control?.text ?? local;
  const setSearch = control?.change ?? setLocal;
  const query = useMemo(() => control?.query ?? parseSearch(search), [control?.query, search]);
  const [filterType,  setFilterType]  = useState<FilterType>('all');
  const [filterCat,   setFilterCat]   = useState('');
  const [sortBy,      setSortBy]      = useState<SortBy>('date_desc');
  const [groupBy,     setGroupBy]     = useState<GroupByOption>('date');
  const [dateFrom,    setDateFrom]    = useState('');
  const [dateTo,      setDateTo]      = useState('');
  const [valueMin,    setValueMin]    = useState('');
  const [valueMax,    setValueMax]    = useState('');
  const [filterOrigin, setFilterOrigin] = useState('');
  const [filterReconciliationStatus, setFilterReconciliationStatus] =
    useState<ReconciliationStatusFilter>('all');
  const [filterRisk, setFilterRisk] = useState<RiskFilter>('all');
  const [filterWhere, setFilterWhere] = useState('');
  const [filterPerson, setFilterPerson] = useState('');
  const [filterPayWay, setFilterPayWay] = useState<PayWay | ''>('');

  // ── Annotate risk scores on full list (once per transactions change) ───────
  const annotated = useMemo(() => annotateRiskScores(transactions), [transactions]);

  const people = useMemo(() => providedPeople ?? cardPeople(transactions), [providedPeople, transactions]);

  // ── Derivados simples ──────────────────────────────────────────────────────
  const minCents = readAmount(valueMin);
  const maxCents = readAmount(valueMax);

  const invalid = query.error || ((valueMin.trim() && minCents === null) || (valueMax.trim() && maxCents === null)
    ? 'Valor inválido. Use 93,56 ou 1.234,56.'
    : minCents !== null && maxCents !== null && minCents > maxCents ? 'O valor mínimo supera o máximo.'
    : dateFrom && dateTo && dateFrom > dateTo ? 'A data inicial supera a final.' : '');

  // ── Lista de categorias disponíveis ───────────────────────────────────────
  const categoryOptions = useMemo(() => {
    const byName = new Map<string, string>();
    categories.filter(c => c.isActive).forEach(c => byName.set(c.name, c.name));
    transactions.forEach(tx => { const n = tx.category ?? 'Outros'; byName.set(n, n); });
    ALLOWED_CATEGORIES.forEach(c => byName.set(c, c));
    return [...byName.values()].sort((a, b) =>
      a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })
    );
  }, [categories, transactions]);

  // ── Lista filtrada + ordenada ──────────────────────────────────────────────
  const criteria = useMemo<TransactionFilterCriteria>(() => ({
    query, names, invalid, search, filterType, filterCat, dateFrom, dateTo, minCents, maxCents,
    filterOrigin, filterReconciliationStatus, filterRisk, filterWhere, people, filterPerson, filterPayWay, sortBy,
  }), [
    query, names, invalid, search, filterType, filterCat, dateFrom, dateTo, minCents, maxCents,
    filterOrigin, filterReconciliationStatus, filterRisk, filterWhere, people, filterPerson, filterPayWay, sortBy,
  ]);
  const filtered = useMemo<Transaction[]>(
    () => applyTransactionFilters(annotated, criteria),
    [annotated, criteria],
  );
  /** Mesmo filtro aplicado a outro conjunto (ex.: histórico completo para exportar). */
  const filterTransactions = useCallback(
    (all: Transaction[]) => applyTransactionFilters(annotateRiskScores(all), criteria),
    [criteria],
  );

  // ── Grupos ────────────────────────────────────────────────────────────────
  const groups = useMemo<Group[]>(() => {
    if (groupBy === 'none') return [buildTransactionGroup('', '', filtered)];

    const map = new Map<string, Transaction[]>();
    filtered.forEach(tx => {
      const key = groupBy === 'date'
        ? (tx.date ?? 'sem-data')
        : groupBy === 'month'
        ? ((tx.date ?? '').slice(0, 7) || 'sem-data')
        : (tx.category ?? 'Outros');
      if (!map.has(key)) map.set(key, []);
      map.get(key)!.push(tx);
    });

    // Map preserva a ordem do primeiro lançamento já ordenado de cada grupo.
    const keys = [...map.keys()];
    // A regra vale para a lista inteira: a soma dos grupos fecha com o total do topo.
    const skipInvoicePayments = hasCardPurchases(filtered);
    return keys.map(k => buildTransactionGroup(
      k,
      groupBy === 'date' ? getDateLabel(k) : groupBy === 'month' ? getMonthLabel(k) : k,
      map.get(k)!,
      skipInvoicePayments,
    ));
  }, [filtered, groupBy]);

  // ── Stats da lista filtrada ───────────────────────────────────────────────
  const stats = useMemo(() => {
    const totals = calculateTransactionTotalsCents(filtered);
    return { count: filtered.length, ...totals };
  }, [filtered]);

  // ── Entradas para o virtualizador ─────────────────────────────────────────
  const virtualRowEntries = useMemo<VirtualRowEntry[]>(() => {
    const rows: VirtualRowEntry[] = [];
    for (const group of groups) {
      if (group.key) rows.push({ kind: 'header', group });
      for (const tx of group.items) rows.push({ kind: 'row', tx });
    }
    return rows;
  }, [groups]);

  const useVirtualList = filtered.length > VIRTUAL_THRESHOLD;

  // ── Contagem por categoria (sem filtro de categoria) ──────────────────────
  const baseForCategoryCounts = useMemo(
    () => criteria.filterCat ? applyTransactionFilters(annotated, { ...criteria, filterCat: '' }) : filtered,
    [annotated, criteria, filtered],
  );

  const catCounts = useMemo<Record<string, number>>(() => {
    const map: Record<string, number> = {};
    baseForCategoryCounts.forEach(tx => {
      const c = tx.category ?? 'Outros';
      map[c] = (map[c] ?? 0) + 1;
    });
    return map;
  }, [baseForCategoryCounts]);

  // ── Intervalo de datas carregado ──────────────────────────────────────────
  const loadedDateRange = useMemo<{ min: string; max: string } | null>(() => {
    let minDate: string | null = null;
    let maxDate: string | null = null;
    for (const tx of transactions) {
      const date = tx.date;
      if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
      if (minDate === null || date < minDate) minDate = date;
      if (maxDate === null || date > maxDate) maxDate = date;
    }
    return minDate && maxDate ? { min: minDate, max: maxDate } : null;
  }, [transactions]);

  const hasDateFilterActive = Boolean(dateFrom || dateTo);

  const shouldShowDateScopeNotice = hasDateFilterActive && (
    !loadedDateRange ||
    (dateFrom ? dateFrom < loadedDateRange.min : false) ||
    (dateTo   ? dateTo   > loadedDateRange.max : false)
  );

  const snapshot = useMemo<FilterSnapshot>(() => ({
    search: search.trim(), filterType, filterCat, dateFrom, dateTo,
    valueMin: valueMin.trim(), valueMax: valueMax.trim(),
    filterOrigin, filterReconciliationStatus, filterRisk, filterWhere, filterPerson, filterPayWay,
  }), [search, filterType, filterCat, dateFrom, dateTo, valueMin, valueMax,
    filterOrigin, filterReconciliationStatus, filterRisk, filterWhere, filterPerson, filterPayWay]);

  // ── Chips de filtros activos ──────────────────────────────────────────────
  const activeFilters = useMemo<ActiveFilter[]>(() => {
    const clear: Record<FilterId, () => void> = {
      where: () => setFilterWhere(''),
      person: () => setFilterPerson(''),
      'pay-way': () => setFilterPayWay(''),
      type: () => setFilterType('all'),
      cat: () => setFilterCat(''),
      search: () => setSearch(''),
      'date-from': () => setDateFrom(''),
      'date-to': () => setDateTo(''),
      'value-min': () => setValueMin(''),
      'value-max': () => setValueMax(''),
      origin: () => setFilterOrigin(''),
      reconciliation: () => setFilterReconciliationStatus('all'),
      risk: () => setFilterRisk('all'),
    };
    return describeFilters(snapshot, names, people).map(item => ({ ...item, clear: clear[item.id] }));
  }, [snapshot, names, people, setSearch]);

  const applySnapshot = useCallback((f: FilterSnapshot) => {
    setSearch(f.search);
    setFilterType(f.filterType);
    setFilterCat(f.filterCat);
    setDateFrom(f.dateFrom);
    setDateTo(f.dateTo);
    setValueMin(f.valueMin);
    setValueMax(f.valueMax);
    setFilterOrigin(f.filterOrigin);
    setFilterReconciliationStatus(f.filterReconciliationStatus);
    setFilterRisk(f.filterRisk);
    setFilterWhere(f.filterWhere ?? '');
    setFilterPerson(f.filterPerson ?? '');
    setFilterPayWay(f.filterPayWay ?? '');
  }, [setSearch]);

  const clearAllFilters = useCallback(() => {
    setSearch('');
    setFilterType('all');
    setFilterCat('');
    setDateFrom('');
    setDateTo('');
    setValueMin('');
    setValueMax('');
    setFilterOrigin('');
    setFilterReconciliationStatus('all');
    setFilterRisk('all');
    setFilterWhere('');
    setFilterPerson('');
    setFilterPayWay('');
  }, [setSearch]);

  return {
    filterTransactions, invalid, query, snapshot, applySnapshot,
    // Estado + setters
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
    // Valores derivados
    minCents,
    maxCents,
    categoryOptions,
    filtered,
    groups,
    stats,
    virtualRowEntries,
    useVirtualList,
    catCounts,
    loadedDateRange,
    hasDateFilterActive,
    shouldShowDateScopeNotice,
    activeFilters,
    clearAllFilters,
  };
}
