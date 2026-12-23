import ImportButton from '../features/transactions/ImportButton';
import { useCallback, useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { ListChecks, TrendingUp, TrendingDown, Scale, CalendarRange, PiggyBank, type LucideIcon } from 'lucide-react';
import { FinanceWorkspaceHeader } from '../features/transactions/components/FinanceWorkspaceHeader';
import TransactionsManager from '../features/transactions/TransactionsManager';
import type { ImportResult, Transaction } from '../shared/types/transaction';
import type { BulkUpdate } from '../hooks/useTransactions';
import { calculateTransactionTotalsCents } from '../features/transactions/transactionGroupUtils';
import { fromCentavos } from '../shared/types/money';
import type { UserCategory } from '../shared/schemas/categorySchemas';
import { filterTransactionsByPeriod, periodBounds, type HistoryPeriod } from '../features/transactions/historyPeriod';
import { isInDisplayedMonth } from '../hooks/useFinancialData';
import { moduleCard } from '../shared/components/ui/ModuleLayout';
import type { CategoryRule } from '../hooks/useCategoryRules';
import DiversosReviewQueue, { type DiversosApplyResult } from '../features/transactions/diversos/DiversosReviewQueue';
import { sameRuleKeyword, type DiversosGroup } from '../features/transactions/diversos/diversosQueue';
import { FALLBACK_CATEGORY } from '../utils/aiCategorize';

type PeriodKind = HistoryPeriod['kind'];

const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
];

const PERIOD_OPTIONS: Array<{ kind: PeriodKind; label: string }> = [
  { kind: 'month', label: 'Mês do topo' },
  { kind: 'year',  label: 'Ano inteiro' },
  { kind: 'range', label: 'De / até' },
  { kind: 'all',   label: 'Tudo' },
];

interface StatPillProps {
  icon: LucideIcon;
  label: string;
  value: string;
  colorClass: string;
}

function StatPill({ icon: Icon, label, value, colorClass }: StatPillProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      className={`flex min-w-0 flex-col items-start gap-1 rounded-xl border bg-quantum-card px-3 py-2.5 sm:p-4 ${colorClass}`}
    >
      <div className="flex items-center gap-2">
        <Icon aria-hidden="true" className="w-4 h-4 shrink-0" />
        <p className="text-xs font-medium text-quantum-fgMuted">{label}</p>
      </div>
      <div className="min-w-0 w-full">
        <p className="break-words text-base min-[360px]:text-lg sm:text-xl font-semibold font-mono text-quantum-fg">{value}</p>
      </div>
    </motion.div>
  );
}

function fmt(n: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
}

interface Props {
  /** Lançamentos do mês escolhido no topo. */
  transactions?: Transaction[];
  /** Todos os lançamentos carregados, para ver um ano ou um período de uma vez. */
  allTransactions?: Transaction[];
  /** Ano do topo, ponto de partida do filtro "Ano inteiro". */
  currentYear?: number;
  /** Mês do topo e módulo de conta: recortam a exportação do histórico completo (MOV01). */
  currentMonth?: number;
  activeModule?: string;
  loading: boolean;
  onEdit: (tx: Transaction) => void;
  onDeleteRequest: (tx: Transaction | null) => void;
  onBatchDelete: (ids: string[]) => Promise<void>;
  onBatchImport?: (txs: Partial<Transaction>[]) => Promise<ImportResult | undefined>;
  importRules?: import('../hooks/useCategoryRules').UserCategoryRule[];
  onBulkUpdate?: (ids: string[], updates: BulkUpdate) => Promise<void>;
  isBulkUpdating?: boolean;
  undoLastBulkUpdate?: () => Promise<void>;
  isUndoing?: boolean;
  hasUndoSnapshot?: boolean;
  clearBulkSnapshot?: () => void;
  uid?: string;
  /** Cartões do usuário: nomes para o filtro "Onde" e o selo de cada linha. */
  cards?: ReadonlyArray<{ id: string; name: string }>;
  categories?: UserCategory[];
  // ── Paginação ────────────────────────────────────────────────────────────
  hasMoreTransactions?: boolean;
  isLoadingMore?: boolean;
  loadedCount?: number;
  loadMoreTransactions?: () => Promise<void>;
  // ── Busca server-side ────────────────────────────────────────────────────
  serverCategoryFilter?: string;
  onServerCategoryFilter?: (cat: string) => void;
  onAddNew?: () => void;
  // ── Revisar Diversos ─────────────────────────────────────────────────────
  /** Regras gravadas: a fila não cria outra com o mesmo texto. */
  categoryRules?: CategoryRule[];
  onAddRule?: (keyword: string, category: string) => Promise<void>;
  onRemoveRule?: (ruleId: string) => Promise<void>;
  /** Esconde a fila (modo privacidade esconde valores e não deixa mudar em lote). */
  hideDiversosReview?: boolean;
}

export default function HistoryPage({
  transactions: monthTransactions = [],
  allTransactions,
  currentYear = new Date().getFullYear(),
  currentMonth,
  activeModule = 'geral',
  loading,
  onEdit,
  onDeleteRequest,
  onBatchDelete,
  onBatchImport,
  importRules,
  onBulkUpdate,
  isBulkUpdating = false,
  undoLastBulkUpdate,
  isUndoing = false,
  hasUndoSnapshot = false,
  clearBulkSnapshot,
  uid,
  categories = [],
  hasMoreTransactions,
  isLoadingMore,
  loadedCount,
  loadMoreTransactions,
  serverCategoryFilter,
  onServerCategoryFilter,
  onAddNew,
  cards,
  categoryRules = [],
  onAddRule,
  onRemoveRule,
  hideDiversosReview = false,
}: Props) {
  const [periodKind, setPeriodKind] = useState<PeriodKind>('month');
  const [periodYear, setPeriodYear] = useState(currentYear);
  const [rangeFrom,  setRangeFrom]  = useState('');
  const [rangeTo,    setRangeTo]    = useState('');
  const yearId = useId();
  const fromId = useId();
  const toId   = useId();

  const period = useMemo<HistoryPeriod>(() => (periodKind === 'year'
    ? { kind: 'year', year: periodYear }
    : periodKind === 'range'
      ? { kind: 'range', from: rangeFrom, to: rangeTo }
      : { kind: periodKind }), [periodKind, periodYear, rangeFrom, rangeTo]);
  const invalidRange = periodKind === 'range' && periodBounds(period) === null;

  // Sem a lista completa (testes antigos), o filtro de período cai no mês.
  const transactions = useMemo(
    () => (period.kind === 'month' || !allTransactions
      ? monthTransactions
      : filterTransactionsByPeriod(allTransactions, period)),
    [period, allTransactions, monthTransactions],
  );

  // MOV01: a exportação do histórico completo usa o mesmo período da tela.
  // Sem o mês do topo (testes antigos), o histórico completo segue sem recorte.
  const fullHistoryScope = useMemo<((tx: Transaction) => boolean) | undefined>(() => {
    if (period.kind === 'month') {
      return currentMonth === undefined
        ? undefined
        : (tx: Transaction) => isInDisplayedMonth(tx, activeModule, currentMonth, currentYear);
    }
    return (tx: Transaction) => filterTransactionsByPeriod([tx], period).length === 1;
  }, [period, currentMonth, currentYear, activeModule]);

  // O filtro da lista só procura no período da tela. No mês do topo, os outros
  // lançamentos carregados ficam disponíveis para a lista avisar quantos o mesmo
  // filtro acharia fora do mês e oferecer "Tudo" (ex.: R$ 250,00 em outro mês).
  const outsidePeriod = useMemo(() => {
    if (period.kind !== 'month' || !allTransactions) return undefined;
    const inMonth = new Set(monthTransactions.map(tx => tx.id));
    const label = currentMonth !== undefined && currentMonth >= 1 && currentMonth <= 12
      ? `${MONTH_NAMES[currentMonth - 1]} de ${currentYear}`
      : 'o mês do topo';
    return {
      label,
      transactions: filterTransactionsByPeriod(allTransactions, { kind: 'all' }).filter(tx => !inMonth.has(tx.id)),
      onShowAll: () => setPeriodKind('all'),
    };
  }, [period.kind, allTransactions, monthTransactions, currentMonth, currentYear]);

  const years = useMemo(() => {
    const set = new Set<number>([currentYear, new Date().getFullYear()]);
    (allTransactions ?? []).forEach(tx => {
      const y = Number((tx.date ?? '').slice(0, 4));
      if (y >= 1990 && y <= 2100) set.add(y);
    });
    return [...set].sort((a, b) => b - a);
  }, [allTransactions, currentYear]);

  const selectCls = 'min-h-11 min-w-0 max-w-full px-3 py-1.5 rounded-lg bg-quantum-bgSecondary border border-quantum-border text-quantum-fg text-sm focus:outline-none focus:ring-1 focus:ring-quantum-accent';

  // Soma em centavos; transferência entre contas próprias fica fora de entradas e saídas.
  const stats = useMemo(() => {
    const t = calculateTransactionTotalsCents(transactions);
    return {
      count:    transactions.length,
      totalIn:  fromCentavos(t.totalInCents),
      totalOut: fromCentavos(t.totalOutCents),
      invested: fromCentavos(t.investedCents),
      net:      fromCentavos(t.netCents),
    };
  }, [transactions]);

  const netPositive = stats.net >= 0;

  // Revisar Diversos: muda os lançamentos do pagador e cria a regra para os próximos.
  const applyDiversos = useCallback(async (group: DiversosGroup, category: string): Promise<DiversosApplyResult> => {
    if (!onBulkUpdate) throw new Error('Sem atualização em lote.');
    await onBulkUpdate(group.ids, { category });
    const ruleExists = categoryRules.some(rule => sameRuleKeyword(rule.keyword, group.keyword));
    if (!group.canCreateRule || !onAddRule || ruleExists) return { ruleCreated: false };
    try {
      await onAddRule(group.keyword, category);
      return { ruleCreated: true };
    } catch {
      return { ruleCreated: false };
    }
  }, [onBulkUpdate, onAddRule, categoryRules]);

  // Desfazer volta os mesmos lançamentos para Diversos (não depende da última
  // ação em lote da lista) e tira a regra que a fila criou.
  const undoDiversos = useCallback(async (group: DiversosGroup, category: string, ruleCreated: boolean) => {
    if (!onBulkUpdate) return;
    await onBulkUpdate(group.ids, { category: FALLBACK_CATEGORY });
    if (!ruleCreated || !onRemoveRule) return;
    const rule = categoryRules.find(r => r.category === category && sameRuleKeyword(r.keyword, group.keyword));
    if (rule) await onRemoveRule(rule.id);
  }, [onBulkUpdate, onRemoveRule, categoryRules]);

  return (
    <div className="space-y-5 animate-in fade-in duration-500 relative z-10 min-w-0">

      <FinanceWorkspaceHeader
        title="Movimentações"
        icon={ListChecks}
        description="Revise seus lançamentos, filtre o histórico e exporte os resultados."
      />

      {onBatchImport && uid && (
        <section aria-label="Conferência mensal" className={`flex flex-wrap items-center justify-between gap-3 ${moduleCard} px-4 py-2 sm:py-4`}>
          <div className="min-w-0 max-w-prose">
            <h2 className="text-sm font-semibold text-quantum-fg">Conferência mensal</h2>
            <p className="mt-1 text-xs leading-relaxed text-quantum-fgMuted max-sm:hidden">
              Importe o extrato e revise os lançamentos. Depois, na aba Contas, compare com o saldo do banco usando “Fechar o mês”, se disponível na conta.
            </p>
          </div>
          <ImportButton
            uid={uid}
            existingTransactions={allTransactions ?? monthTransactions}
            userRules={importRules}
            onImportTransactions={onBatchImport}
            showLabel
          />
        </section>
      )}

      {!loading && !hideDiversosReview && onBulkUpdate && (
        <DiversosReviewQueue
          transactions={allTransactions ?? monthTransactions}
          categories={categories}
          {...(importRules ? { userRules: importRules } : {})}
          onApply={applyDiversos}
          onUndo={undoDiversos}
        />
      )}

      {!loading && stats.count > 0 && (
        <section aria-label="Resumo do período" className="min-w-0 space-y-2">
          <h2 className="text-sm font-semibold text-quantum-fg">Resumo do período</h2>
          <p className="text-xs text-quantum-fgMuted">Considera os lançamentos carregados do período, antes dos filtros da lista.</p>
          <motion.div
            className={`grid grid-cols-2 gap-2 sm:gap-3 ${stats.invested !== 0 ? 'md:grid-cols-3 xl:grid-cols-5' : 'md:grid-cols-4'}`}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.1 }}
          >
            <StatPill icon={ListChecks} label="Total" value={`${stats.count} ${stats.count === 1 ? 'lançamento' : 'lançamentos'}`} colorClass="border-quantum-border" />
            <StatPill icon={TrendingUp} label="Entradas" value={fmt(stats.totalIn)}                         colorClass="border-quantum-border text-quantum-accent" />
            <StatPill icon={TrendingDown} label="Saídas" value={fmt(stats.totalOut)}                        colorClass="border-quantum-border text-quantum-red" />
            {stats.invested !== 0 && (
              <StatPill icon={PiggyBank} label="Investido" value={fmt(stats.invested)} colorClass="border-quantum-border" />
            )}
            <StatPill
              icon={Scale}
              label="Saldo"
              value={`${netPositive ? '+' : ''}${fmt(stats.net)}`}
              colorClass={netPositive ? 'border-quantum-accent/40 text-quantum-accent' : 'border-quantum-red/40 text-quantum-red'}
            />
          </motion.div>
        </section>
      )}

      {allTransactions && (
        <div className="flex flex-wrap items-center gap-1 rounded-xl border border-quantum-border bg-quantum-card p-1.5 sm:gap-2 sm:p-2" role="group" aria-label="Período">
          <CalendarRange className="w-4 h-4 text-quantum-fgMuted max-sm:hidden" aria-hidden="true" />
          {PERIOD_OPTIONS.map(opt => (
            <button
              key={opt.kind}
              type="button"
              aria-pressed={periodKind === opt.kind}
              onClick={() => setPeriodKind(opt.kind)}
              className={`min-h-11 px-1 py-1.5 max-sm:flex-1 sm:px-3 rounded-lg text-xs sm:text-sm font-medium border transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                periodKind === opt.kind
                  ? 'bg-quantum-accent/15 border-quantum-accent/40 text-quantum-fg'
                  : 'border-quantum-border text-quantum-fgMuted hover:bg-quantum-bgSecondary'
              }`}
            >
              {opt.label}
            </button>
          ))}
          {periodKind === 'year' && (
            <>
              <label htmlFor={yearId} className="sr-only">Ano</label>
              <select id={yearId} value={periodYear} onChange={e => setPeriodYear(Number(e.target.value))} className={selectCls}>
                {years.map(y => <option key={y} value={y}>{y}</option>)}
              </select>
            </>
          )}
          {periodKind === 'range' && (
            <>
              <label htmlFor={fromId} className="text-sm text-quantum-fgMuted">De</label>
              <input id={fromId} type="date" value={rangeFrom} onChange={e => setRangeFrom(e.target.value)} className={selectCls} />
              <label htmlFor={toId} className="text-sm text-quantum-fgMuted">Até</label>
              <input id={toId} type="date" value={rangeTo} onChange={e => setRangeTo(e.target.value)} className={selectCls} />
            </>
          )}
          {invalidRange && (
            <p role="alert" className="w-full text-sm text-quantum-red">A data inicial precisa ser antes da final.</p>
          )}
          {periodKind !== 'month' && hasMoreTransactions && (
            <p className="w-full text-xs text-quantum-fgMuted">
              Mostrando os lançamentos já carregados. Use "Carregar mais" no fim da lista para trazer os mais antigos.
            </p>
          )}
        </div>
      )}

      <motion.div
        className={`min-w-0 ${moduleCard} overflow-hidden`}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
      >
        <TransactionsManager
          transactions={transactions}
          loading={loading}
          onEdit={onEdit}
          onDeleteRequest={(tx) => onDeleteRequest(tx)}
          onBatchDelete={onBatchDelete}
          onBulkUpdate={onBulkUpdate}
          isBulkUpdating={isBulkUpdating}
          undoLastBulkUpdate={undoLastBulkUpdate}
          isUndoing={isUndoing}
          hasUndoSnapshot={hasUndoSnapshot}
          clearBulkSnapshot={clearBulkSnapshot}
          categories={categories}
          {...(uid ? { uid } : {})}
          {...(hasMoreTransactions !== undefined ? { hasMoreTransactions } : {})}
          {...(isLoadingMore !== undefined ? { isLoadingMore } : {})}
          {...(loadedCount !== undefined ? { loadedCount } : {})}
          {...(loadMoreTransactions ? { loadMoreTransactions } : {})}
          {...(onServerCategoryFilter ? { onServerCategoryFilter } : {})}
          {...(serverCategoryFilter !== undefined ? { serverCategoryFilter } : {})}
          {...(onAddNew ? { onAddNew } : {})}
          {...(fullHistoryScope ? { fullHistoryScope } : {})}
          {...(outsidePeriod ? { outsidePeriod } : {})}
          {...(cards ? { cards } : {})}
        />
      </motion.div>
    </div>
  );
}
