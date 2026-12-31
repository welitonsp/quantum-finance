// src/features/transactions/components/TransactionList.tsx
// Lista de transações: virtualizada ou por grupos, com botão "Carregar mais"
import { type RefObject } from 'react';
import { AnimatePresence } from 'framer-motion';
import { Filter, RotateCcw, ChevronDown, Search } from 'lucide-react';
import type { VirtualItem, Virtualizer } from '@tanstack/react-virtual';
import type { Transaction } from '../../../shared/types/transaction';
import { GroupHeader } from './GroupHeader';
import { TransactionRow } from './TransactionRow';

interface TransactionGroup {
  key: string;
  label: string;
  count: number;
  totalInCents: number;
  totalOutCents: number;
  netCents: number;
  items: Transaction[];
}

type VirtualRowEntry =
  | { kind: 'header'; group: { label: string; count: number; totalInCents: number; totalOutCents: number; netCents: number } }
  | { kind: 'row'; tx: Transaction };

interface TransactionListProps {
  filtered: Transaction[];
  groups: TransactionGroup[];
  activeFiltersCount: number;
  selected: Set<string>;
  onToggle: (id: string) => void;
  onEdit: (tx: Transaction) => void;
  onDeleteRequest: (tx: Transaction) => void;
  onHistory: (tx: Transaction) => void;
  onInstallmentClick: (tx: Transaction) => void;
  onClearAllFilters: () => void;

  // Virtualizer
  useVirtualList: boolean;
  listRef: RefObject<HTMLDivElement | null>;
  rowVirtualizer: Virtualizer<HTMLDivElement, Element>;
  virtualRowEntries: VirtualRowEntry[];

  // Load more
  hasMoreTransactions: boolean;
  isLoadingMore: boolean;
  loadedCount?: number | undefined;
  onLoadMore: () => Promise<void>;
  /** Filtro ativo e mais histórico no servidor: procurar com o mesmo filtro em todo o histórico. */
  onSearchFullHistory?: (() => void) | undefined;
}

export function TransactionList({
  filtered,
  groups,
  activeFiltersCount,
  selected,
  onToggle,
  onEdit,
  onDeleteRequest,
  onHistory,
  onInstallmentClick,
  onClearAllFilters,
  useVirtualList,
  listRef,
  rowVirtualizer,
  virtualRowEntries,
  hasMoreTransactions,
  isLoadingMore,
  loadedCount,
  onLoadMore,
  onSearchFullHistory,
}: TransactionListProps) {
  return (
    <div ref={listRef} className="flex-1 overflow-y-auto px-4 pb-4 pt-1 md:px-5 md:pb-5 space-y-2 custom-scrollbar">
      <h2 className="sr-only">Lançamentos</h2>
      {filtered.length === 0 ? (
        <div role="status" className="flex flex-col items-center justify-center py-20 gap-4 text-center">
          <div className="p-5 bg-quantum-card rounded-3xl border border-quantum-border">
            <Filter className="w-10 h-10 text-quantum-fgMuted" />
          </div>
          <div>
            <p className="font-semibold text-quantum-fg mb-1">
              {hasMoreTransactions
                ? 'Nenhuma movimentação nos lançamentos carregados.'
                : activeFiltersCount > 0
                ? 'Nenhuma movimentação encontrada para os filtros atuais.'
                : 'Nenhum resultado encontrado'}
            </p>
            <p className="text-xs text-quantum-fgMuted">
              {hasMoreTransactions && onSearchFullHistory
                ? 'A busca olhou só os lançamentos carregados. Procure com o mesmo filtro em todo o histórico.'
                : hasMoreTransactions
                ? 'Carregue mais movimentações para continuar procurando.'
                : activeFiltersCount > 0
                ? 'Verifique se o mês selecionado corresponde ao período filtrado ou limpe os filtros.'
                : 'Tente ajustar os filtros ou importar um extrato bancário.'}
            </p>
          </div>
          {hasMoreTransactions && onSearchFullHistory && (
            <button type="button" onClick={onSearchFullHistory} className="btn-quantum-primary flex min-h-11 items-center gap-2 px-4 text-sm">
              <Search className="w-4 h-4" aria-hidden="true" /> Procurar no histórico completo
            </button>
          )}
          {activeFiltersCount > 0 && (
            <button onClick={onClearAllFilters} className="btn-quantum-secondary flex items-center gap-2 text-xs">
              <RotateCcw className="w-3.5 h-3.5" /> Limpar filtros
            </button>
          )}
        </div>
      ) : useVirtualList ? (
        <>
          <div
            role="list"
            aria-label="Lista de movimentações"
            style={{ height: `${rowVirtualizer.getTotalSize()}px`, position: 'relative' }}
          >
            {rowVirtualizer.getVirtualItems().map((virtualItem: VirtualItem) => {
              const entry = virtualRowEntries[virtualItem.index];
              return (
                <div
                  key={virtualItem.key}
                  // Mede a altura real: no celular a linha passa dos 80px estimados.
                  ref={rowVirtualizer.measureElement}
                  data-index={virtualItem.index}
                  // Só parte das linhas existe na página: sem isto o leitor de tela contaria só elas.
                  role="listitem"
                  aria-posinset={virtualItem.index + 1}
                  aria-setsize={virtualRowEntries.length}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${virtualItem.start}px)`,
                    paddingBottom: entry?.kind === 'row' ? '6px' : '4px',
                  }}
                >
                  {entry?.kind === 'header' ? (
                    <GroupHeader
                      label={entry.group.label}
                      count={entry.group.count}
                      totalInCents={entry.group.totalInCents}
                      totalOutCents={entry.group.totalOutCents}
                      netCents={entry.group.netCents}
                    />
                  ) : entry?.kind === 'row' ? (
                    <TransactionRow
                      tx={entry.tx}
                      isSelected={selected.has(entry.tx.id)}
                      onToggle={onToggle}
                      onEdit={onEdit}
                      onDelete={onDeleteRequest}
                      onHistory={onHistory}
                      onInstallmentClick={onInstallmentClick}
                    />
                  ) : null}
                </div>
              );
            })}
          </div>

        </>
      ) : (
        <>
          <AnimatePresence mode="popLayout">
            {groups.map(group => (
              <div key={group.key || 'ungrouped'}>
                {group.key && (
                  <GroupHeader
                    label={group.label}
                    count={group.count}
                    totalInCents={group.totalInCents}
                    totalOutCents={group.totalOutCents}
                    netCents={group.netCents}
                  />
                )}
                <div role="list" aria-label={group.label || 'Lista de movimentações'} className="space-y-1.5 mb-2">
                  {group.items.map(tx => (
                    <TransactionRow
                      key={tx.id}
                      inList
                      tx={tx}
                      isSelected={selected.has(tx.id)}
                      onToggle={onToggle}
                      onEdit={onEdit}
                      onDelete={onDeleteRequest}
                      onHistory={onHistory}
                      onInstallmentClick={onInstallmentClick}
                    />
                  ))}
                </div>
              </div>
            ))}
          </AnimatePresence>

        </>
      )}
      <LoadMoreButton
        hasMore={hasMoreTransactions}
        isLoading={isLoadingMore}
        loadedCount={loadedCount}
        onLoad={onLoadMore}
      />
    </div>
  );
}

function LoadMoreButton({
  hasMore,
  isLoading,
  loadedCount,
  onLoad,
}: {
  hasMore: boolean;
  isLoading: boolean;
  loadedCount?: number | undefined;
  onLoad: () => Promise<void>;
}) {
  if (!hasMore && !isLoading) return null;
  return (
    <div className="flex flex-col items-center gap-1.5 py-5">
      <button
        onClick={() => void onLoad()}
        disabled={isLoading || !onLoad}
        className="flex items-center gap-2 px-4 py-2.5 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-sm font-semibold text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/30 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
      >
        {isLoading ? (
          <>
            <span className="w-4 h-4 border-2 border-quantum-fgMuted/30 border-t-quantum-fgMuted rounded-full animate-spin" />
            Carregando mais...
          </>
        ) : (
          <>
            <ChevronDown className="w-4 h-4" />
            Carregar mais movimentações
          </>
        )}
      </button>
      {loadedCount !== undefined && (
        <span role="status" className="text-xs text-quantum-fgMuted font-mono">
          {loadedCount} movimentações carregadas
        </span>
      )}
    </div>
  );
}
