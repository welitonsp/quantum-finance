// src/features/transactions/components/TransactionToolbar.tsx
// Barra de filtros, busca, ordenação, tabs e exportação
import { useEffect, useId, useRef, useState, type RefObject } from 'react';
import CategoryOptions from '../../../shared/components/CategoryOptions';
import type { GroupedCategoryLike } from '../../../shared/data/categoryCatalog';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Search, Filter, X, SlidersHorizontal,
  TrendingUp, TrendingDown, Minus, Tag, ArrowUpDown,
  Layers, History, Download, AlertTriangle, Check,
  ArrowRightLeft, RotateCcw, Wallet, User, Smartphone,
} from 'lucide-react';
import { transactionsToCSV, downloadCSV, generateMonthlyReportCSV } from '../../../utils/exportCSV';
import type { Transaction } from '../../../shared/types/transaction';
import { PAY_WAYS, type CardPerson, type PayWay } from '../../../lib/cardPeople';
import { FilterChip } from './FilterChip';
import {
  SOURCE_LABELS,
  type SortBy,
  type GroupByOption,
  type FilterType,
  type ReconciliationStatusFilter,
  type RiskFilter,
} from '../hooks/useTransactionFilters';

interface ActiveFilter {
  id: string;
  label: string;
  clear: () => void;
}

/** Uma opção do filtro "Onde": uma conta ou um cartão. */
export interface WhereOption { value: string; label: string; group: 'Contas' | 'Cartões' }

interface TransactionToolbarProps {
  /** Filtro com erro: a exportação fica bloqueada para não gerar um CSV vazio ou errado. */
  invalidFilter?: string;
  // Search
  localSearch: string;
  onSearchChange: (value: string) => void;

  // Type tabs
  filterType: FilterType;
  setFilterType: (v: FilterType) => void;

  // Reconciliation filter
  filterReconciliationStatus: ReconciliationStatusFilter;
  setFilterReconciliationStatus: (v: ReconciliationStatusFilter) => void;

  // Advanced filters panel
  filtersOpen: boolean;
  setFiltersOpen: (v: boolean | ((prev: boolean) => boolean)) => void;

  // Advanced filter values
  filterCat: string;
  setFilterCat: (v: string) => void;
  filterOrigin: string;
  setFilterOrigin: (v: string) => void;
  sortBy: SortBy;
  setSortBy: (v: SortBy) => void;
  groupBy: GroupByOption;
  setGroupBy: (v: GroupByOption) => void;
  dateFrom: string;
  setDateFrom: (v: string) => void;
  dateTo: string;
  setDateTo: (v: string) => void;
  valueMin: string;
  setValueMin: (v: string) => void;
  valueMax: string;
  setValueMax: (v: string) => void;
  categoryOptions: string[];
  /** Categorias da pessoa, para separar as opções por grupo. */
  categoryGroups?: ReadonlyArray<GroupedCategoryLike>;
  catCounts: Record<string, number>;

  // Risk filter
  filterRisk: RiskFilter;
  setFilterRisk: (v: RiskFilter) => void;

  // "Onde": conta ou cartão (vazio = tudo)
  filterWhere?: string;
  setFilterWhere?: (v: string) => void;
  whereOptions?: WhereOption[];

  // Quem usou o cartão e como pagou (aparece quando alguma fatura informa)
  people?: readonly CardPerson[];
  filterPerson?: string;
  setFilterPerson?: (v: string) => void;
  filterPayWay?: PayWay | '';
  setFilterPayWay?: (v: PayWay | '') => void;

  // Server category filter
  serverCategoryFilter?: string | undefined;
  onServerCategoryFilter?: ((cat: string) => void) | undefined;

  // Active filters / chips
  activeFilters: ActiveFilter[];
  clearAllFilters: () => void;
  shouldShowDateScopeNotice: boolean;

  // Drawers / actions
  onOpenAudit: () => void;

  // Export
  filtered: Transaction[];
  transactions: Transaction[];
  /** Histórico completo para o relatório mensal (a lista da tela é só uma janela). */
  loadReportTransactions?: () => Promise<Transaction[]>;
  /** Há lançamentos mais antigos ainda não carregados: o recorte atual é parcial. */
  hasMoreTransactions?: boolean;
  /**
   * Aplica ao histórico completo exatamente o filtro da tela (inclusive a
   * categoria filtrada no servidor). Sem ele, não se oferece exportação completa.
   */
  filterFullHistory?: (all: Transaction[]) => Transaction[];
  /** Nome de cada conta por id, para a coluna Conta do CSV. */
  accountNames?: ReadonlyMap<string, string>;

  // Report picker state (lifted to parent to keep simple)
  reportPickerOpen: boolean;
  setReportPickerOpen: (v: boolean | ((prev: boolean) => boolean)) => void;
  reportYear: number;
  setReportYear: (v: number) => void;
  reportMonth: number;
  setReportMonth: (v: number) => void;

  // Ref for search input focus (Alt+F)
  searchRef: RefObject<HTMLInputElement | null>;
}

const TYPE_TABS: { v: FilterType; label: string; short?: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { v: 'all',           label: 'Todos',          icon: Minus          },
  { v: 'entrada',       label: 'Entradas',        icon: TrendingUp     },
  { v: 'saida',         label: 'Saídas',          icon: TrendingDown   },
  { v: 'transferencia', label: 'Transferências',  short: 'Transf.', icon: ArrowRightLeft },
];

const QUICK_RECON_FILTERS = [
  { v: 'all'          as const, label: 'Todas',                      icon: Minus         },
  { v: 'reconciled'   as const, label: 'Conciliadas',                icon: Check         },
  { v: 'unreconciled' as const, label: 'Importadas não conciliadas', icon: AlertTriangle },
];

/** Ícone com nome embaixo no celular; ícone e nome lado a lado em telas maiores. */
const toolButton = 'flex min-h-11 min-w-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-xs font-semibold transition-colors sm:flex-row sm:gap-1.5 sm:px-2.5';

export function TransactionToolbar({
  localSearch,
  onSearchChange,
  filterType,
  setFilterType,
  filterReconciliationStatus,
  setFilterReconciliationStatus,
  filtersOpen,
  setFiltersOpen,
  filterCat,
  setFilterCat,
  filterOrigin,
  setFilterOrigin,
  filterWhere = '',
  setFilterWhere,
  whereOptions = [],
  people = [],
  filterPerson = '',
  setFilterPerson,
  filterPayWay = '',
  setFilterPayWay,
  sortBy,
  setSortBy,
  groupBy,
  setGroupBy,
  dateFrom,
  setDateFrom,
  dateTo,
  setDateTo,
  valueMin,
  setValueMin,
  valueMax,
  setValueMax,
  categoryOptions,
  categoryGroups,
  catCounts,
  filterRisk,
  setFilterRisk,
  serverCategoryFilter = '',
  onServerCategoryFilter,
  activeFilters,
  clearAllFilters,
  shouldShowDateScopeNotice,
  onOpenAudit,
  filtered,
  accountNames,
  transactions,
  loadReportTransactions,
  hasMoreTransactions = false,
  filterFullHistory,
  reportPickerOpen,
  setReportPickerOpen,
  reportYear,
  setReportYear,
  reportMonth,
  setReportMonth,
  searchRef,
  invalidFilter,
}: TransactionToolbarProps) {
  const fieldId = useId();
  const [generatingReport, setGeneratingReport] = useState(false);
  const [exportScopeOpen, setExportScopeOpen] = useState(false);
  const [exportingFull, setExportingFull] = useState(false);

  const exportDate = () => new Date().toISOString().slice(0, 10);

  // Cada exportação completa tem um número. Se o filtro mudar (ou ficar
  // inválido) enquanto o histórico carrega, a leitura antiga é descartada e
  // nenhum arquivo sai com um filtro que já não é o da tela.
  const exportRequest = useRef(0);
  useEffect(() => {
    exportRequest.current += 1;
    setExportingFull(false);
  }, [filterFullHistory, invalidFilter]);
  useEffect(() => () => { exportRequest.current += 1; }, []);

  function downloadLoaded(partial: boolean): void {
    if (invalidFilter) return;
    if (filtered.length === 0) {
      // Nunca baixar um CSV só com o cabeçalho.
      toast.error('Nenhum lançamento com este filtro para exportar. Nenhum arquivo foi gerado.');
      return;
    }
    const csv = transactionsToCSV(filtered, accountNames);
    downloadCSV(`quantum-finance-transacoes-${exportDate()}${partial ? '-parcial' : ''}.csv`, csv);
    setExportScopeOpen(false);
    toast.success(partial
      ? `CSV parcial: ${filtered.length} lançamento(s) dos carregados.`
      : `${filtered.length} lançamento(s) exportado(s).`);
  }

  function handleExportClick(): void {
    if (invalidFilter) return;
    // MOV01: com histórico incompleto, informar o recorte antes de baixar.
    if (hasMoreTransactions) setExportScopeOpen(open => !open);
    else downloadLoaded(false);
  }

  async function handleExportFull(): Promise<void> {
    if (!loadReportTransactions || !filterFullHistory || invalidFilter) return;
    const mine = ++exportRequest.current;
    setExportingFull(true);
    try {
      const all = await loadReportTransactions();
      if (mine !== exportRequest.current) {
        toast.error('O filtro mudou enquanto o histórico carregava. Nenhum arquivo foi gerado; exporte de novo.');
        return;
      }
      const rows = filterFullHistory(all);
      if (rows.length === 0) {
        toast.error('Nenhum lançamento com este filtro em todo o histórico. Nenhum arquivo foi gerado.');
        return;
      }
      downloadCSV(`quantum-finance-transacoes-${exportDate()}-completo.csv`, transactionsToCSV(rows, accountNames));
      setExportScopeOpen(false);
      toast.success(`${rows.length} lançamento(s) exportado(s) do histórico completo com o filtro atual.`);
    } catch {
      if (mine === exportRequest.current) {
        toast.error('Não foi possível carregar todo o histórico. Nenhum arquivo foi gerado.');
      }
    } finally {
      if (mine === exportRequest.current) setExportingFull(false);
    }
  }

  async function handleMonthlyReport(): Promise<void> {
    const pad = (n: number) => String(n).padStart(2, '0');
    setGeneratingReport(true);
    try {
      const source = loadReportTransactions ? await loadReportTransactions() : transactions;
      const csv = generateMonthlyReportCSV(source, reportYear, reportMonth);
      downloadCSV(`relatorio-${reportYear}-${pad(reportMonth)}.csv`, csv);
      setReportPickerOpen(false);
    } catch {
      // Sem o histórico completo o relatório sairia incompleto em silêncio.
      toast.error('Não foi possível carregar todos os lançamentos. O relatório não foi gerado.');
    } finally {
      setGeneratingReport(false);
    }
  }
  const hasAdvancedFilter =
    filtersOpen || !!filterCat || !!dateFrom || !!dateTo || !!valueMin || !!valueMax || !!filterOrigin || filterReconciliationStatus !== 'all';

  return (
    <div className="p-3 sm:p-4 md:p-5 border-b border-quantum-border bg-quantum-bg/40 space-y-4">
      <div className="flex flex-wrap gap-2 items-center">
        {/* Search */}
        <div className="relative min-w-0 basis-full sm:flex-1 sm:basis-56">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-quantum-fgMuted" />
          <input
            ref={searchRef}
            type="text"
            aria-label="Pesquisar descrição ou categoria"
            aria-describedby={`${fieldId}-dica`}
            placeholder="Descrição, valor (250,00), >500 ou mês... (Alt+F)"
            value={localSearch}
            onChange={e => onSearchChange(e.target.value)}
            className="input-quantum min-h-11 pl-10 pr-11 py-2.5 text-sm"
          />
          <span id={`${fieldId}-dica`} className="sr-only">
            Também aceita valor exato como 250,00, faixa como 100 a 300, comparação como maior que 500, mês como março ou data como 05/12/2026.
          </span>
          {localSearch && (
            <button
              onClick={() => onSearchChange('')}
              aria-label="Limpar busca"
              className="absolute right-0 top-0 grid min-h-11 min-w-11 place-items-center rounded-xl text-quantum-fgMuted hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
            >
              <X className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>

        {/* Type tabs */}
        <div role="group" aria-label="Tipo de movimentação" className="grid w-full min-w-0 grid-cols-4 gap-1 rounded-xl border border-quantum-border bg-quantum-bgSecondary p-1 sm:flex sm:w-auto sm:flex-wrap">
          {TYPE_TABS.map(({ v, label, short, icon: Icon }) => (
            <button
              key={v}
              type="button"
              onClick={() => setFilterType(v)}
              aria-pressed={filterType === v}
              aria-label={label}
              className={`flex min-h-11 min-w-0 items-center justify-center gap-1.5 rounded-lg px-1 py-1.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent sm:justify-start sm:px-2 ${
                filterType === v
                  ? v === 'entrada'       ? 'bg-quantum-accentDim text-quantum-accent border border-quantum-accent/20'
                  : v === 'saida'         ? 'bg-quantum-redDim   text-quantum-red    border border-quantum-red/20'
                  : v === 'transferencia' ? 'bg-blue-500/15 text-blue-400 border border-blue-500/25'
                  :                         'bg-quantum-cardHover text-quantum-fg border border-quantum-border'
                  : 'text-quantum-fgMuted hover:text-quantum-fg'
              }`}
            >
              <Icon className="w-3 h-3 max-sm:hidden" aria-hidden="true" />
              {short && <span className="sm:hidden">{short}</span>}
              <span className={short ? 'max-sm:hidden' : undefined}>{label}</span>
            </button>
          ))}
        </div>

        {/* Onde: conta ou cartão */}
        {setFilterWhere && whereOptions.length > 0 && (
          <div className={`relative min-w-0 basis-full sm:basis-auto ${filtersOpen || filterWhere ? '' : 'max-sm:hidden'}`}>
            <Wallet className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-quantum-fgMuted" aria-hidden="true" />
            <select
              value={filterWhere}
              onChange={e => setFilterWhere(e.target.value)}
              aria-label="Onde: conta ou cartão"
              className="input-quantum min-h-11 appearance-none py-2 pl-9 pr-3 text-xs font-semibold"
            >
              <option value="">Contas e cartões</option>
              {(['Contas', 'Cartões'] as const).map(group => {
                const items = whereOptions.filter(o => o.group === group);
                return items.length > 0 && (
                  <optgroup key={group} label={group}>
                    {items.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                  </optgroup>
                );
              })}
            </select>
          </div>
        )}

        {/* Quem comprou e como pagou, segundo a fatura do cartão */}
        {setFilterPerson && people.length > 0 && (
          <div className={`relative min-w-0 basis-full sm:basis-auto ${filtersOpen || filterPerson ? '' : 'max-sm:hidden'}`}>
            <User className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-quantum-fgMuted" aria-hidden="true" />
            <select
              value={filterPerson}
              onChange={e => setFilterPerson(e.target.value)}
              aria-label="Quem usou o cartão"
              className="input-quantum min-h-11 appearance-none py-2 pl-9 pr-3 text-xs font-semibold"
            >
              <option value="">Quem comprou</option>
              {people.map(p => <option key={p.id} value={p.id}>{p.label}</option>)}
            </select>
          </div>
        )}
        {setFilterPayWay && people.length > 0 && (
          <div className={`relative min-w-0 basis-full sm:basis-auto ${filtersOpen || filterPayWay ? '' : 'max-sm:hidden'}`}>
            <Smartphone className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-quantum-fgMuted" aria-hidden="true" />
            <select
              value={filterPayWay}
              onChange={e => setFilterPayWay(e.target.value as PayWay | '')}
              aria-label="Como a compra no cartão foi paga"
              className="input-quantum min-h-11 appearance-none py-2 pl-9 pr-3 text-xs font-semibold"
            >
              <option value="">Como pagou</option>
              {(Object.keys(PAY_WAYS) as PayWay[]).map(way => <option key={way} value={way}>{PAY_WAYS[way].label}</option>)}
            </select>
          </div>
        )}

        {/* Reconciliation quick-filter (no celular, em Filtros há a mesma escolha) */}
        <div role="group" aria-label="Conciliação" className="hidden sm:flex min-w-0 flex-wrap gap-1 rounded-xl border border-quantum-border bg-quantum-bgSecondary p-1">
          {QUICK_RECON_FILTERS.map(({ v, label, icon: Icon }) => (
            <button
              key={v}
              type="button"
              onClick={() => setFilterReconciliationStatus(v)}
              aria-pressed={filterReconciliationStatus === v}
              aria-label={label}
              className={`flex min-h-11 min-w-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-left text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                filterReconciliationStatus === v
                  ? v === 'reconciled'   ? 'bg-emerald-500/10 text-emerald-400 border border-emerald-500/20'
                  : v === 'unreconciled' ? 'bg-amber-500/10   text-amber-400   border border-amber-500/20'
                  :                        'bg-quantum-cardHover text-quantum-fg       border border-quantum-border'
                  : 'text-quantum-fgMuted hover:text-quantum-fg'
              }`}
              title={label}
            >
              <Icon className="w-3 h-3" aria-hidden="true" />
              <span className="break-words">{label}</span>
            </button>
          ))}
        </div>

        {/* Action buttons */}
        <div className="relative grid w-full min-w-0 grid-cols-4 gap-1.5 sm:flex sm:w-auto sm:flex-wrap sm:items-center sm:gap-2">
          <button
            onClick={() => setFiltersOpen(o => !o)}
            aria-label="Filtros avançados"
            aria-expanded={filtersOpen}
            className={`${toolButton} border ${
              hasAdvancedFilter
                ? 'bg-quantum-accentDim border-quantum-accent/30 text-quantum-accent'
                : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
            }`}
            title="Filtros avançados"
          >
            <SlidersHorizontal className="w-4 h-4" aria-hidden="true" />
            <span className="sm:hidden">Filtros</span>
          </button>

          <button
            onClick={onOpenAudit}
            aria-label="Histórico de ações"
            className={`${toolButton} border border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/20`}
            title="Histórico de ações"
          >
            <History className="w-4 h-4" />
            <span>Histórico</span>
          </button>

          <div className="sm:relative">
            <button
              onClick={handleExportClick}
              disabled={!!invalidFilter}
              aria-expanded={hasMoreTransactions ? exportScopeOpen : undefined}
              aria-controls={hasMoreTransactions ? `${fieldId}-export` : undefined}
              aria-label="Exportar CSV"
              className={`${toolButton} w-full bg-quantum-card border border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/40 disabled:cursor-not-allowed disabled:opacity-50`}
              title={invalidFilter ? 'Corrija o filtro para exportar' : 'Exportar transações filtradas como CSV'}
            >
              <Download className="w-3.5 h-3.5" />
              <span className="sm:hidden">Exportar</span>
              <span className="hidden sm:inline">Exportar CSV</span>
            </button>

            {hasMoreTransactions && exportScopeOpen && !invalidFilter && (
              <div
                id={`${fieldId}-export`}
                role="dialog"
                aria-label="Escopo da exportação"
                className="absolute inset-x-0 top-full z-50 mt-2 space-y-2 rounded-2xl border border-quantum-border bg-quantum-card p-3 text-xs shadow-2xl sm:left-auto sm:right-0 sm:w-72"
              >
                <p className="text-quantum-fg">
                  Só parte do histórico está carregada: {transactions.length} lançamento(s).
                  O filtro atual encontrou {filtered.length} entre eles. Lançamentos mais antigos ficam de fora.
                </p>
                <button
                  type="button"
                  onClick={() => downloadLoaded(true)}
                  disabled={filtered.length === 0}
                  className="w-full rounded-xl border border-quantum-border px-3 py-2 font-semibold text-quantum-fg hover:bg-quantum-bgSecondary disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {filtered.length === 0
                    ? 'Nenhum dos carregados tem este filtro'
                    : `Baixar os ${filtered.length} carregados (parcial)`}
                </button>
                {loadReportTransactions && filterFullHistory && (
                  <button
                    type="button"
                    onClick={() => { void handleExportFull(); }}
                    disabled={exportingFull}
                    aria-busy={exportingFull}
                    className="w-full rounded-xl border border-quantum-accent/30 bg-quantum-accent/15 px-3 py-2 font-semibold text-quantum-accent hover:bg-quantum-accent/25 disabled:opacity-60 disabled:cursor-wait"
                  >
                    {exportingFull ? 'Carregando histórico…' : 'Carregar todo o histórico e exportar com este filtro'}
                  </button>
                )}
              </div>
            )}
          </div>

          {/* Monthly report picker */}
          <div className="sm:relative">
            <button
              type="button"
              aria-expanded={reportPickerOpen}
              aria-controls={`${fieldId}-report`}
              onClick={() => setReportPickerOpen(o => !o)}
              aria-label="Relatório mensal"
              className={`${toolButton} w-full bg-quantum-card border border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/40`}
              title="Baixar relatório mensal em CSV"
            >
              <Layers className="w-3.5 h-3.5" />
              <span className="sm:hidden">Relatório</span>
              <span className="hidden sm:inline">Relatório Mensal</span>
            </button>

            <AnimatePresence>
              {reportPickerOpen && (
                <motion.div
                  initial={{ opacity: 0, y: 6, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0,  scale: 1 }}
                  exit={{ opacity: 0, y: 4, scale: 0.97 }}
                  id={`${fieldId}-report`}
                  className="absolute inset-x-0 top-full z-50 mt-2 rounded-2xl border border-quantum-border bg-quantum-card p-3 shadow-2xl sm:left-auto sm:w-60"
                  onClick={e => e.stopPropagation()}
                >
                  <p className="text-xs font-semibold text-quantum-fgMuted mb-3">Período do Relatório</p>
                  <div className="grid grid-cols-2 gap-2 mb-3">
                    <div>
                      <label htmlFor={`${fieldId}-month`} className="text-xs text-quantum-fgMuted">Mês</label>
                      <select
                        id={`${fieldId}-month`}
                        value={reportMonth}
                        onChange={e => setReportMonth(Number(e.target.value))}
                        className="input-quantum w-full text-sm mt-1"
                      >
                        {Array.from({ length: 12 }, (_, i) => i + 1).map(m => (
                          <option key={m} value={m}>
                            {new Date(2000, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long' })}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor={`${fieldId}-year`} className="text-xs text-quantum-fgMuted">Ano</label>
                      <select
                        id={`${fieldId}-year`}
                        value={reportYear}
                        onChange={e => setReportYear(Number(e.target.value))}
                        className="input-quantum w-full text-sm mt-1"
                      >
                        {Array.from({ length: 5 }, (_, i) => new Date().getFullYear() - i).map(y => (
                          <option key={y} value={y}>{y}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  <button
                    onClick={() => { void handleMonthlyReport(); }}
                    disabled={generatingReport}
                    aria-busy={generatingReport}
                    className="w-full flex items-center justify-center gap-2 py-2 rounded-xl text-xs font-semibold bg-quantum-accent/15 border border-quantum-accent/30 text-quantum-accent hover:bg-quantum-accent/25 transition-colors disabled:opacity-60 disabled:cursor-wait"
                  >
                    <Download className="w-3.5 h-3.5" />
                    {generatingReport ? 'Gerando…' : 'Baixar CSV'}
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      {/* Advanced filters panel */}
      <AnimatePresence>
        {filtersOpen && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div className="pt-2 space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="relative">
                  <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-quantum-fgMuted" />
                  <select
                    value={filterCat}
                    onChange={e => setFilterCat(e.target.value)}
                    aria-label="Filtrar por categoria"
                    className="input-quantum pl-9 py-2 text-xs appearance-none"
                  >
                    <option value="">Todas as categorias</option>
                    <CategoryOptions
                      names={categoryOptions}
                      categories={categoryGroups}
                      label={c => `${c} (${catCounts[c] ?? 0})`}
                    />
                  </select>
                </div>

                {onServerCategoryFilter && (
                  <div className="relative">
                    <span className="pointer-events-none absolute -top-1.5 left-2 z-10 rounded bg-quantum-bgSecondary px-1 text-xs font-semibold text-blue-400">
                      Servidor
                    </span>
                    <Tag className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-blue-400/70" />
                    <select
                      value={serverCategoryFilter}
                      onChange={e => onServerCategoryFilter(e.target.value)}
                      aria-label="Filtrar por categoria no servidor"
                      className="input-quantum pl-9 py-2 text-xs appearance-none border-blue-500/30 focus:border-blue-500/60"
                    >
                      <option value="">Todas (servidor)</option>
                      <CategoryOptions names={categoryOptions} categories={categoryGroups} />
                    </select>
                  </div>
                )}

                <div className="relative">
                  <Filter className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-quantum-fgMuted" />
                  <select
                    value={filterOrigin}
                    onChange={e => setFilterOrigin(e.target.value)}
                    aria-label="Filtrar por origem"
                    className="input-quantum pl-9 py-2 text-xs appearance-none"
                  >
                    <option value="">Todas as origens</option>
                    {Object.entries(SOURCE_LABELS).map(([val, label]) => (
                      <option key={val} value={val}>{label}</option>
                    ))}
                  </select>
                </div>

                <div className="relative">
                  <span className="pointer-events-none absolute -top-1.5 left-2 z-10 rounded bg-quantum-bgSecondary px-1 text-xs font-semibold text-quantum-fgMuted">
                    Conciliação
                  </span>
                  <Check className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-quantum-fgMuted" />
                  <select
                    value={filterReconciliationStatus}
                    onChange={e => setFilterReconciliationStatus(e.target.value as ReconciliationStatusFilter)}
                    aria-label="Filtrar por status de conciliação"
                    className="input-quantum pl-9 py-2 text-xs appearance-none"
                  >
                    <option value="all">Todas</option>
                    <option value="reconciled">Conciliadas</option>
                    <option value="unreconciled">Importadas não conciliadas</option>
                  </select>
                </div>

                <div className="relative">
                  <span className="pointer-events-none absolute -top-1.5 left-2 z-10 rounded bg-quantum-bgSecondary px-1 text-xs font-semibold text-quantum-fgMuted">
                    Risco
                  </span>
                  <select
                    value={filterRisk}
                    onChange={e => setFilterRisk(e.target.value as RiskFilter)}
                    aria-label="Filtrar por score de risco"
                    className="input-quantum pl-3 py-2 text-xs appearance-none"
                  >
                    <option value="all">Todos os riscos</option>
                    <option value="elevated">🟡 Elevadas ou anômalas</option>
                    <option value="anomalous">🔴 Apenas anômalas</option>
                  </select>
                </div>

                <div className="relative">
                  <ArrowUpDown className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-quantum-fgMuted" />
                  <select
                    value={sortBy}
                    onChange={e => setSortBy(e.target.value as SortBy)}
                    aria-label="Ordenar movimentações"
                    className="input-quantum pl-9 py-2 text-xs appearance-none"
                  >
                    <option value="date_desc">Data (mais recente)</option>
                    <option value="date_asc">Data (mais antiga)</option>
                    <option value="value_desc">Valor (maior → menor)</option>
                    <option value="value_asc">Valor (menor → maior)</option>
                    <option value="cat">Categoria (A-Z)</option>
                  </select>
                </div>

                <div className="relative">
                  <Layers className="absolute left-3 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-quantum-fgMuted" />
                  <select
                    value={groupBy}
                    onChange={e => setGroupBy(e.target.value as GroupByOption)}
                    aria-label="Agrupar movimentações"
                    className="input-quantum pl-9 py-2 text-xs appearance-none"
                  >
                    <option value="date">Agrupar por Data</option>
                    <option value="month">Agrupar por Mês</option>
                    <option value="category">Agrupar por Categoria</option>
                    <option value="none">Sem Agrupamento</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="filter-date-from" className="block text-xs text-quantum-fgMuted mb-1">
                    Data início
                  </label>
                  <input
                    id="filter-date-from"
                    type="date"
                    value={dateFrom}
                    onChange={e => setDateFrom(e.target.value)}
                    aria-label="Filtrar a partir de"
                    max={dateTo || undefined}
                    className="input-quantum py-2 text-xs w-full"
                  />
                </div>
                <div>
                  <label htmlFor="filter-date-to" className="block text-xs text-quantum-fgMuted mb-1">
                    Data fim
                  </label>
                  <input
                    id="filter-date-to"
                    type="date"
                    value={dateTo}
                    onChange={e => setDateTo(e.target.value)}
                    aria-label="Filtrar até"
                    min={dateFrom || undefined}
                    className="input-quantum py-2 text-xs w-full"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="filter-value-min" className="block text-xs text-quantum-fgMuted mb-1">
                    Valor mínimo
                  </label>
                  <input
                    id="filter-value-min"
                    type="text"
                    value={valueMin}
                    onChange={e => setValueMin(e.target.value)}
                    aria-label="Valor mínimo"
                    placeholder="R$ 0,00"
                    className="input-quantum py-2 text-xs w-full"
                  />
                </div>
                <div>
                  <label htmlFor="filter-value-max" className="block text-xs text-quantum-fgMuted mb-1">
                    Valor máximo
                  </label>
                  <input
                    id="filter-value-max"
                    type="text"
                    value={valueMax}
                    onChange={e => setValueMax(e.target.value)}
                    aria-label="Valor máximo"
                    placeholder="R$ 0,00"
                    className="input-quantum py-2 text-xs w-full"
                  />
                </div>
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Date scope notice */}
      <AnimatePresence>
        {shouldShowDateScopeNotice && (
          <motion.div
            role="note"
            aria-live="polite"
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="flex items-start gap-1.5 rounded-lg border border-quantum-gold/25 bg-quantum-goldDim/35 px-2.5 py-2"
          >
            <AlertTriangle className="w-3.5 h-3.5 text-quantum-gold shrink-0 mt-0.5" aria-hidden="true" />
            <p className="text-xs leading-snug text-quantum-fgMuted">
              Atenção: o filtro de data atua apenas sobre as movimentações carregadas. Para consultar outro mês, altere o mês no topo.
            </p>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Active filter chips */}
      <AnimatePresence>
        {activeFilters.length > 0 && (
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            className="flex flex-wrap items-center gap-1.5 rounded-lg border border-quantum-border bg-quantum-bgSecondary/50 px-2.5 py-2"
          >
            <span className="text-xs text-quantum-fgMuted">Filtros aplicados:</span>
            {activeFilters.map((f) => (
              <FilterChip key={f.id} label={f.label} onRemove={f.clear} />
            ))}
            <button onClick={clearAllFilters} aria-label="Limpar todos os filtros" className="text-xs text-quantum-fgMuted hover:text-quantum-red transition-colors inline-flex items-center gap-1">
              <RotateCcw className="w-3 h-3" aria-hidden="true" /> Limpar tudo
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
