import ImportButton from '../features/transactions/ImportButton';
import { useCallback, useId, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarRange } from 'lucide-react';
import TransactionsManager from '../features/transactions/TransactionsManager';
import type { ImportResult, Transaction } from '../shared/types/transaction';
import type { BulkUpdate } from '../hooks/useTransactions';
import type { Debt } from '../hooks/useDebts';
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
  onBulkUpdate?: (ids: string[], updates: BulkUpdate) => Promise<readonly string[] | void>;
  isBulkUpdating?: boolean;
  undoLastBulkUpdate?: () => Promise<readonly string[] | void>;
  isUndoing?: boolean;
  hasUndoSnapshot?: boolean;
  clearBulkSnapshot?: () => void;
  uid?: string;
  /** Cartões do usuário: nomes para o filtro "Onde" e o selo de cada linha. */
  cards?: ReadonlyArray<{ id: string; name: string }>;
  /** Dívidas, para dizer de qual delas são os pagamentos ao re-categorizar. */
  debts?: readonly Debt[];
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
  debts,
  categoryRules = [],
  onAddRule,
  onRemoveRule,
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
  // ação em lote da lista) e tira a regra que a fila criou. O que recebeu outra
  // categoria depois fica como está.
  const undoDiversos = useCallback(async (group: DiversosGroup, category: string, ruleCreated: boolean) => {
    if (!onBulkUpdate) return;
    const still = new Set((allTransactions ?? monthTransactions).filter(tx => tx.category === category).map(tx => tx.id));
    const ids = group.ids.filter(id => still.has(id));
    if (ids.length > 0) await onBulkUpdate(ids, { category: FALLBACK_CATEGORY });
    if (!ruleCreated || !onRemoveRule) return;
    const rule = categoryRules.find(r => r.category === category && sameRuleKeyword(r.keyword, group.keyword));
    if (rule) await onRemoveRule(rule.id);
  }, [onBulkUpdate, onRemoveRule, categoryRules, allTransactions, monthTransactions]);

  return (
    <div className="space-y-3 animate-in fade-in duration-500 relative z-10 min-w-0">

      {/* O nome da tela já está no topo, no menu e na aba: aqui fica só para leitores de tela. */}
      <h1 className="sr-only">Movimentações</h1>

      {/* Período, Diversos e importação em uma faixa só: a lista fica mais perto do topo. */}
      <div className="flex flex-wrap items-stretch gap-2 sm:gap-3">
        {allTransactions && (
          <div className="flex min-w-0 grow flex-wrap items-center gap-1 max-sm:basis-full rounded-xl border border-quantum-border bg-quantum-card p-1.5 sm:gap-2" role="group" aria-label="Período">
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

        {!loading && onBulkUpdate && (
          <DiversosReviewQueue
            transactions={allTransactions ?? monthTransactions}
            categories={categories}
            {...(importRules ? { userRules: importRules } : {})}
            onApply={applyDiversos}
            onUndo={undoDiversos}
          />
        )}

        {onBatchImport && uid && (
          <section aria-label="Importar extrato" className="flex shrink-0 [&>*]:grow">
            <ImportButton
              uid={uid}
              existingTransactions={allTransactions ?? monthTransactions}
              userRules={importRules}
              onImportTransactions={onBatchImport}
              showLabel
            />
          </section>
        )}
      </div>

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
          {...(allTransactions ? { loadedTransactions: allTransactions } : {})}
          scopeKey={`${JSON.stringify(period)}|${currentYear}-${currentMonth ?? ''}|${activeModule ?? ''}`}
          {...(cards ? { cards } : {})}
          {...(debts ? { debts } : {})}
        />
      </motion.div>
    </div>
  );
}
