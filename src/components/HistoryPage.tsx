import { useMemo } from 'react';
import { motion } from 'framer-motion';
import { ListChecks, TrendingUp, TrendingDown, Scale, type LucideIcon } from 'lucide-react';
import TransactionsManager from '../features/transactions/TransactionsManager';
import type { Transaction } from '../shared/types/transaction';
import type { BulkUpdate } from '../hooks/useTransactions';
import { calculateTransactionTotalsCents } from '../features/transactions/transactionGroupUtils';
import { fromCentavos } from '../shared/types/money';
import type { UserCategory } from '../shared/schemas/categorySchemas';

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
      className={`flex items-center gap-2.5 px-4 py-2.5 rounded-xl border bg-quantum-card/60 backdrop-blur-sm ${colorClass}`}
    >
      <Icon className="w-4 h-4 shrink-0" />
      <div className="min-w-0">
        <p className="text-[10px] font-bold uppercase tracking-widest text-quantum-fgMuted leading-none mb-0.5">{label}</p>
        <p className="text-sm font-bold text-quantum-fg truncate">{value}</p>
      </div>
    </motion.div>
  );
}

function fmt(n: number): string {
  return new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
}

interface Props {
  transactions?: Transaction[];
  loading: boolean;
  onEdit: (tx: Transaction) => void;
  onDeleteRequest: (tx: Transaction | null) => void;
  onBatchDelete: (ids: string[]) => Promise<void>;
  onBatchImport?: (txs: Partial<Transaction>[]) => Promise<unknown> | void;
  onBulkUpdate?: (ids: string[], updates: BulkUpdate) => Promise<void>;
  isBulkUpdating?: boolean;
  undoLastBulkUpdate?: () => Promise<void>;
  isUndoing?: boolean;
  hasUndoSnapshot?: boolean;
  clearBulkSnapshot?: () => void;
  uid?: string;
  categories?: UserCategory[];
  // ── Paginação ────────────────────────────────────────────────────────────
  hasMoreTransactions?: boolean;
  isLoadingMore?: boolean;
  loadedCount?: number;
  loadMoreTransactions?: () => Promise<void>;
  // ── Busca server-side ────────────────────────────────────────────────────
  serverSearchTerm?: string;
  onServerSearch?: (term: string) => void;
  serverCategoryFilter?: string;
  onServerCategoryFilter?: (cat: string) => void;
  onAddNew?: () => void;
}

export default function HistoryPage({
  transactions = [],
  loading,
  onEdit,
  onDeleteRequest,
  onBatchDelete,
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
  serverSearchTerm,
  onServerSearch,
  serverCategoryFilter,
  onServerCategoryFilter,
  onAddNew,
}: Props) {
  // Soma em centavos; transferência entre contas próprias fica fora de entradas e saídas.
  const stats = useMemo(() => {
    const t = calculateTransactionTotalsCents(transactions);
    return {
      count:    transactions.length,
      totalIn:  fromCentavos(t.totalInCents),
      totalOut: fromCentavos(t.totalOutCents),
      net:      fromCentavos(t.netCents),
    };
  }, [transactions]);

  const netPositive = stats.net >= 0;

  return (
    <div className="space-y-5 animate-in fade-in duration-500 relative z-10 flex flex-col h-full">

      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <div className="w-8 h-8 rounded-lg bg-quantum-accent/15 flex items-center justify-center">
              <ListChecks className="w-4 h-4 text-quantum-accent" />
            </div>
            <h1 className="text-2xl font-bold text-quantum-fg tracking-tight">Movimentações</h1>
          </div>
          <p className="text-sm text-quantum-fgMuted ml-10">
            Gestão completa e auditoria de todos os seus lançamentos financeiros.
          </p>
        </div>

        {!loading && stats.count > 0 && (
          <motion.div
            className="flex flex-wrap gap-2 sm:gap-2.5"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ delay: 0.1 }}
          >
            <StatPill icon={ListChecks} label="Total"    value={`${stats.count} lançamentos`}              colorClass="border-quantum-border" />
            <StatPill icon={TrendingUp} label="Entradas" value={fmt(stats.totalIn)}                         colorClass="border-emerald-500/20 text-emerald-400" />
            <StatPill icon={TrendingDown} label="Saídas" value={fmt(stats.totalOut)}                        colorClass="border-red-500/20 text-red-400" />
            <StatPill
              icon={Scale}
              label="Saldo"
              value={`${netPositive ? '+' : ''}${fmt(stats.net)}`}
              colorClass={netPositive ? 'border-emerald-500/30 text-emerald-300' : 'border-red-500/30 text-red-300'}
            />
          </motion.div>
        )}
      </div>

      <motion.div
        className="flex-1 glass-card-quantum rounded-2xl overflow-hidden"
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.05 }}
        style={{ boxShadow: '0 0 40px rgba(0,230,138,0.04), 0 8px 32px rgba(0,0,0,0.4)' }}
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
          {...(onServerSearch ? { onServerSearch } : {})}
          {...(serverSearchTerm !== undefined ? { serverSearchTerm } : {})}
          {...(onServerCategoryFilter ? { onServerCategoryFilter } : {})}
          {...(serverCategoryFilter !== undefined ? { serverCategoryFilter } : {})}
          {...(onAddNew ? { onAddNew } : {})}
        />
      </motion.div>
    </div>
  );
}
