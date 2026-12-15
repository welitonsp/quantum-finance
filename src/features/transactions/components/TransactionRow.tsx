// src/features/transactions/components/TransactionRow.tsx
import React from 'react';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import {
  CheckSquare, Square, ArrowUpRight, ArrowDownRight, ArrowRightLeft,
  Edit3, Trash2, History, AlertTriangle, Check, ShieldAlert, CreditCard,
} from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import { fromCentavos, type Centavos } from '../../../shared/types/money';
import {
  getTransactionAbsCentavos,
  getTransactionOriginLabel,
  isIncome as checkIncome,
  isImportedTransaction,
  isReconciledTransaction,
  isImportedUnreconciledTransaction,
} from '../../../utils/transactionUtils';
import { formatCurrency } from '../../../utils/formatters';
import { getCategoryStyle as catStyle } from '../../../shared/lib/categoryStyles';
import { formatDateShort, RUNNING_BALANCE_HELP } from '../transactionGroupUtils';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TransactionRowProps {
  tx:                     Transaction;
  runningBalanceCents?:   Centavos | undefined;
  isSelected:             boolean;
  onToggle:               (id: string) => void;
  onEdit:                 (tx: Transaction) => void;
  onDelete:               (tx: Transaction) => void;
  onHistory:              (tx: Transaction) => void;
  onInstallmentClick?:    (tx: Transaction) => void;
}

// ─── Componente ───────────────────────────────────────────────────────────────

export const TransactionRow = React.memo(function TransactionRow({
  tx,
  runningBalanceCents,
  isSelected,
  onToggle,
  onEdit,
  onDelete,
  onHistory,
  onInstallmentClick,
}: TransactionRowProps) {
  const isIncome        = checkIncome(tx.type);
  const isTransfer      = tx.type === 'transferencia';
  const cs              = catStyle(tx.category ?? 'Diversos');
  const runningIsPositive = (runningBalanceCents ?? 0) >= 0;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.15 }}
      className={`group flex flex-wrap sm:flex-nowrap items-center gap-x-3 gap-y-1 p-3 sm:px-4 rounded-[14px] border transition-colors duration-150 ${
        isSelected
          ? 'bg-quantum-accentDim border-quantum-accent/30'
          : 'bg-quantum-card border-quantum-border hover:bg-quantum-cardHover'
      }`}
    >
      <button
        onClick={() => onToggle(tx.id)}
        aria-label={`${isSelected ? 'Desmarcar' : 'Selecionar'} movimentação ${tx.description || 'sem descrição'}`}
        className="shrink-0 text-quantum-fgMuted hover:text-quantum-accent transition-colors"
      >
        {isSelected
          ? <CheckSquare className="w-4 h-4 text-quantum-accent" />
          : <Square className="w-4 h-4" />}
      </button>

      <div aria-hidden="true" className={`w-[34px] h-[34px] rounded-[10px] flex items-center justify-center shrink-0 ${
        isTransfer
          ? 'bg-quantum-bgSecondary text-quantum-fgMuted'
          : isIncome
            ? 'bg-quantum-accentDim text-quantum-accent'
            : 'bg-quantum-redDim text-quantum-red'
      }`}>
        {isTransfer
          ? <ArrowRightLeft className="w-4 h-4" />
          : isIncome
            ? <ArrowUpRight className="w-4 h-4" />
            : <ArrowDownRight className="w-4 h-4" />}
      </div>

      <div className="flex-1 min-w-0">
        <p
          className="text-[14px] font-semibold text-quantum-fg truncate leading-tight cursor-copy select-text"
          title="Duplo clique para copiar"
          onDoubleClick={() => {
            if (!tx.description) return;
            navigator.clipboard.writeText(tx.description).then(() => {
              toast.success('Copiado!', { duration: 1500 });
            }).catch(() => undefined);
          }}
        >{tx.description}</p>
        <div className="flex flex-wrap items-center gap-2 mt-1">
          <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-md border ${cs.bg} ${cs.text} ${cs.border}`}>
            {tx.category ?? 'Diversos'}
          </span>

          <div className="flex min-w-0 flex-wrap items-center gap-1.5 border-l border-quantum-border pl-2">
            {isTransfer && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted text-[11px] font-semibold"
                title="Transferência entre contas"
              >
                <ArrowRightLeft className="w-2.5 h-2.5" />
                Transferência
              </span>
            )}

            {tx.installmentGroupId && tx.installmentIndex !== undefined && tx.installmentCount !== undefined && (
              <button
                type="button"
                onClick={e => { e.stopPropagation(); onInstallmentClick?.(tx); }}
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted text-[11px] font-semibold hover:bg-quantum-bgSecondary transition-colors"
                title={`Parcela ${tx.installmentIndex} de ${tx.installmentCount} — clique para gerir`}
              >
                <CreditCard className="w-2.5 h-2.5" />
                {tx.installmentIndex}/{tx.installmentCount}
              </button>
            )}

            {isReconciledTransaction(tx) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-accentDim border border-quantum-accent/25 text-[var(--q-badge-success-fg)] text-[11px] font-semibold"
                title="Transação conciliada com extrato"
              >
                <Check className="w-2.5 h-2.5" />
                Conciliada
              </span>
            )}

            {isImportedUnreconciledTransaction(tx) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-goldDim border border-quantum-gold/25 text-[var(--q-badge-warning-fg)] text-[11px] font-semibold"
                title="Importada do extrato bancário (não conciliada)"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                Importada
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[11px] font-semibold ${
                isImportedTransaction(tx)
                  ? 'bg-quantum-accent/10 border-quantum-accent/25 text-quantum-accent'
                  : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted'
              }`}
              title={`Origem: ${getTransactionOriginLabel(tx)}`}
            >
              {isImportedTransaction(tx)
                ? <ShieldAlert className="w-2.5 h-2.5" />
                : <History className="w-2.5 h-2.5" />}
              {getTransactionOriginLabel(tx)}
            </span>

            {tx.riskScore === 'anomalous' && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-redDim border border-quantum-red/25 text-[var(--q-badge-danger-fg)] text-[11px] font-semibold"
                title="Valor muito acima da média desta categoria"
              >
                <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                Anômala
              </span>
            )}
            {tx.riskScore === 'elevated' && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-goldDim border border-quantum-gold/25 text-[var(--q-badge-warning-fg)] text-[11px] font-semibold"
                title="Valor acima da média desta categoria"
              >
                <AlertTriangle className="w-2.5 h-2.5" aria-hidden="true" />
                Elevada
              </span>
            )}
          </div>

          <span className="text-[11px] text-quantum-fgMuted font-mono border-l border-quantum-border pl-2">
            {formatDateShort(tx.date)}
          </span>
        </div>
      </div>

      <div className="ml-auto flex flex-col items-end gap-0.5 shrink-0 sm:min-w-[118px]">
        <p className={`font-mono font-semibold text-[14px] leading-tight ${
          isTransfer
            ? 'text-quantum-fgMuted'
            : isIncome
              ? 'text-[var(--q-badge-success-fg)]'
              : 'text-quantum-fg'
        }`}>
          {isTransfer ? '⇄ ' : isIncome ? '+' : '-'}{formatCurrency(fromCentavos(getTransactionAbsCentavos(tx)))}
        </p>
        {runningBalanceCents !== undefined && (
          <div
            className="text-right leading-none"
            title={RUNNING_BALANCE_HELP}
            aria-label={`Acumulado visível. ${RUNNING_BALANCE_HELP}`}
          >
            <p className="text-[11px] text-quantum-fgMuted">Acumulado visível</p>
            <span className="sr-only">{RUNNING_BALANCE_HELP}</span>
            <p className={`text-[11px] font-mono font-semibold ${runningIsPositive ? 'text-[var(--q-badge-success-fg)]' : 'text-[var(--q-badge-danger-fg)]'}`}>
              {runningIsPositive ? '+' : ''}{formatCurrency(runningBalanceCents, { cents: true })}
            </p>
          </div>
        )}
      </div>

      <div className="flex w-full sm:w-auto justify-end items-center gap-1 opacity-100 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 md:has-[:focus-visible]:opacity-100 transition-opacity shrink-0">
        <button
          onClick={e => { e.stopPropagation(); onHistory(tx); }}
          className="p-1.5 text-quantum-fgMuted hover:text-quantum-accent hover:bg-quantum-accentDim rounded-lg transition-colors"
          title="Histórico"
          aria-label={`Ver histórico da movimentação ${tx.description || 'sem descrição'}`}
        >
          <History className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={e => { e.stopPropagation(); onEdit(tx); }}
          className="p-1.5 text-quantum-fgMuted hover:text-quantum-accent hover:bg-quantum-accentDim rounded-lg transition-colors"
          title="Editar (E)"
          aria-label={`Editar movimentação ${tx.description || 'sem descrição'}`}
        >
          <Edit3 className="w-3.5 h-3.5" />
        </button>
        <button
          onClick={e => { e.stopPropagation(); onDelete(tx); }}
          className="p-1.5 text-quantum-fgMuted hover:text-quantum-red hover:bg-quantum-redDim rounded-lg transition-colors"
          title="Apagar (Del)"
          aria-label={`Excluir movimentação ${tx.description || 'sem descrição'}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>
    </motion.div>
  );
});

TransactionRow.displayName = 'TransactionRow';
