// src/features/transactions/components/TransactionRow.tsx
import React, { createContext, useContext, useId, useState } from 'react';
import toast from 'react-hot-toast';
import { motion } from 'framer-motion';
import {
  CheckSquare, Square, ArrowUpRight, ArrowDownRight, ArrowRightLeft,
  Edit3, Trash2, History, AlertTriangle, Check, ShieldAlert, CreditCard, Landmark, User,
} from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/types/money';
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
import { formatDateShort } from '../transactionGroupUtils';
import { visibleTags } from '../tagUtils';
import type { Names } from '../movementSearch';
import { cardPeople, whoAndHow, type CardPeople } from '../../../lib/cardPeople';
import { amountKind, amountTone } from './amountTone';

// ─── Onde: conta ou cartão ────────────────────────────────────────────────────

/** Nomes de contas e cartões para o selo de cada linha. Sem provedor, nenhum selo. */
export const TransactionNamesContext = createContext<Names>({});

/** Quem usou o cartão, segundo as faturas importadas. */
export const CardPeopleContext = createContext<CardPeople>(cardPeople([]));

export interface WhereBadge { kind: 'account' | 'card' | 'invoice'; label: string; title: string }

/**
 * Selo que diz onde o lançamento aconteceu. O pagamento de fatura sai da conta
 * e abate o cartão, então é marcado como tal. Transferência já tem selo próprio.
 * Sem nome conhecido para a conta, não há selo (evita mostrar um id).
 */
export function whereBadgeFor(tx: Transaction, names: Names): WhereBadge | null {
  if (tx.type === 'transferencia') return null;
  const card = tx.cardId ? (names.cards?.get(tx.cardId) ?? 'Cartão') : null;
  const account = tx.accountId ? names.accounts?.get(tx.accountId) : undefined;
  if (card && tx.paidInvoiceMonth !== undefined) {
    return {
      kind: 'invoice',
      label: `Fatura ${card}`,
      title: account
        ? `Pagamento da fatura do cartão ${card}, saiu da conta ${account}`
        : `Pagamento da fatura do cartão ${card}`,
    };
  }
  if (card) return { kind: 'card', label: card, title: `Lançado no cartão ${card}` };
  if (account) return { kind: 'account', label: account, title: `Lançado na conta ${account}` };
  return null;
}

// ─── Types ────────────────────────────────────────────────────────────────────

export interface TransactionRowProps {
  tx:                     Transaction;
  isSelected:             boolean;
  onToggle:               (id: string) => void;
  onEdit:                 (tx: Transaction) => void;
  onDelete:               (tx: Transaction) => void;
  onHistory:              (tx: Transaction) => void;
  onInstallmentClick?:    (tx: Transaction) => void;
  /** A linha é o próprio item da lista (na lista virtual, o item é o contêiner). */
  inList?:                boolean;
}

// ─── Componente ───────────────────────────────────────────────────────────────

export const TransactionRow = React.memo(function TransactionRow({
  tx,
  isSelected,
  onToggle,
  onEdit,
  onDelete,
  onHistory,
  onInstallmentClick,
  inList = false,
}: TransactionRowProps) {
  const isIncome        = checkIncome(tx.type);
  const isTransfer      = tx.type === 'transferencia';
  const tone            = amountTone(tx.type);
  const cs              = catStyle(tx.category ?? 'Diversos');
  const tags            = visibleTags(tx.tags);
  const where           = whereBadgeFor(tx, useContext(TransactionNamesContext));
  const who             = whoAndHow(tx, useContext(CardPeopleContext));
  // No celular a linha mostra nome, categoria, conta e valor; tocar nela abre o
  // resto (selos, acumulado e ações). A partir de `md` tudo aparece sempre.
  const [expanded, setExpanded] = useState(false);
  const detailsId       = useId();
  const extraBadge      = expanded ? 'inline-flex' : 'hidden md:inline-flex';

  return (
    <motion.div
      layout
      {...(inList ? { role: 'listitem' } : {})}
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, x: -20 }}
      transition={{ duration: 0.15 }}
      className={`group relative flex flex-wrap items-center gap-x-3 p-3 md:flex-nowrap rounded-xl border transition-colors duration-150 ${
        isSelected
          ? 'bg-quantum-accent/5 border-quantum-accent/25'
          : 'bg-quantum-bgSecondary/50 border-quantum-border hover:border-quantum-accent/20 hover:bg-quantum-bgSecondary'
      }`}
    >
      <button
        type="button"
        onClick={() => setExpanded(open => !open)}
        aria-expanded={expanded}
        aria-controls={detailsId}
        aria-label={`${expanded ? 'Ocultar' : 'Mostrar'} detalhes de ${tx.description || 'movimentação sem descrição'}`}
        className="absolute inset-0 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent md:hidden"
      />

      <button
        onClick={() => onToggle(tx.id)}
        aria-label={`${isSelected ? 'Desmarcar' : 'Selecionar'} movimentação ${tx.description || 'sem descrição'}`}
        className="relative -m-3.5 p-3.5 md:m-0 md:p-0 shrink-0 text-quantum-fgMuted hover:text-quantum-accent transition-colors"
      >
        {isSelected
          ? <CheckSquare className="w-4 h-4 text-quantum-accent" />
          : <Square className="w-4 h-4" />}
      </button>

      <div aria-hidden="true" className={`hidden w-8 h-8 rounded-xl md:flex items-center justify-center shrink-0 ${
        isTransfer
          ? 'bg-blue-500/15 text-blue-400'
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
          className="text-sm font-semibold text-quantum-fg line-clamp-2 break-words md:line-clamp-1 md:break-all leading-tight cursor-copy select-text"
          title="Duplo clique para copiar"
          onDoubleClick={() => {
            if (!tx.description) return;
            navigator.clipboard.writeText(tx.description).then(() => {
              toast.success('Copiado!', { duration: 1500 });
            }).catch(() => undefined);
          }}
        >{tx.description}</p>
        <div className={`flex items-center gap-x-2 gap-y-1 mt-1 md:flex-wrap ${expanded || who ? 'flex-wrap' : 'overflow-hidden'}`}>
          <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-md border ${cs.bg} ${cs.text} ${cs.border}`}>
            {tx.category ?? 'Diversos'}
          </span>
          {who && (
            <span
              className="inline-flex shrink-0 items-center gap-1 rounded-md border border-quantum-accent/25 bg-quantum-accent/10 px-1.5 py-0.5 text-xs font-semibold text-quantum-fg"
              title={who.title}
            >
              <User className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
              <span className="sr-only">{who.title}</span>
              <span aria-hidden="true">{who.label}</span>
            </span>
          )}
          {/* No celular fechado, o selo da pessoa já diz que foi no cartão. */}
          {where && (
            <span
              className={`${who && !expanded ? 'hidden md:inline-flex' : 'inline-flex'} min-w-0 max-w-[12rem] items-center gap-1 truncate rounded-md border px-1.5 py-0.5 text-xs font-semibold ${
                where.kind === 'account'
                  ? 'border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted'
                  : 'border-orange-500/25 bg-orange-500/10 text-orange-400'
              }`}
              title={where.title}
            >
              {where.kind === 'account'
                ? <Landmark className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />
                : <CreditCard className="h-2.5 w-2.5 shrink-0" aria-hidden="true" />}
              <span className="sr-only">{where.title}</span>
              <span aria-hidden="true" className="truncate">{where.label}</span>
            </span>
          )}
          {tags.length > 0 && (
            <span className={`${extraBadge} flex-wrap items-center gap-1`} aria-label="Etiquetas">
              {tags.slice(0, 3).map(tag => (
                <span key={tag} className="text-xs font-semibold px-1.5 py-0.5 rounded-md border border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted">
                  #{tag}
                </span>
              ))}
              {tags.length > 3 && (
                <span className="text-xs text-quantum-fgMuted" title={tags.slice(3).map(t => `#${t}`).join(' ')}>
                  +{tags.length - 3}
                </span>
              )}
            </span>
          )}

          <div className={`${expanded ? 'flex' : 'hidden md:flex'} flex-wrap items-center gap-1.5 md:flex-nowrap md:border-l border-quantum-border md:pl-2`}>
            {isTransfer && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-blue-500/10 border border-blue-500/25 text-blue-400 text-xs font-semibold"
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
                className="relative inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted text-xs font-semibold hover:bg-quantum-bgSecondary transition-colors"
                title={`Parcela ${tx.installmentIndex} de ${tx.installmentCount} — clique para gerenciar`}
              >
                <CreditCard className="w-2.5 h-2.5" />
                {tx.installmentIndex}/{tx.installmentCount}
              </button>
            )}

            {isReconciledTransaction(tx) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-emerald-500/10 border border-emerald-500/25 text-emerald-400 text-xs font-semibold"
                title="Transação conciliada com extrato"
              >
                <Check className="w-2.5 h-2.5" />
                Conciliada
              </span>
            )}

            {isImportedUnreconciledTransaction(tx) && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-400 text-xs font-semibold"
                title="Importada do extrato bancário (não conciliada)"
              >
                <AlertTriangle className="w-2.5 h-2.5" />
                Importada
              </span>
            )}

            <span
              className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-xs font-semibold ${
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
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-red-500/10 border border-red-500/25 text-red-400 text-xs font-semibold"
                title="Valor muito acima da média desta categoria"
              >
                🔴 Anômala
              </span>
            )}
            {tx.riskScore === 'elevated' && (
              <span
                className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md bg-amber-500/10 border border-amber-500/25 text-amber-400 text-xs font-semibold"
                title="Valor acima da média desta categoria"
              >
                🟡 Elevada
              </span>
            )}
          </div>

          <span className={`${expanded ? '' : 'hidden md:inline'} text-xs text-quantum-fgMuted font-mono md:border-l border-quantum-border md:pl-2`}>
            {formatDateShort(tx.date)}
          </span>
        </div>
      </div>

      <div className="flex flex-col items-end gap-0.5 shrink-0 md:min-w-[118px]">
        {/* Leitores de tela costumam pular o sinal de menos: o tipo vai por extenso. */}
        <span className="sr-only">{tone.srLabel}</span>
        <p
          data-amount-kind={amountKind(tx.type)}
          className={`font-mono font-semibold text-sm leading-tight whitespace-nowrap ${tone.className}`}
        >
          {tone.sign}{formatCurrency(fromCentavos(getTransactionAbsCentavos(tx)))}
        </p>
      </div>

      <div id={detailsId} className={`${expanded ? 'flex' : 'hidden'} relative mt-3 w-full justify-between sm:justify-end gap-1 border-t border-quantum-border pt-2 md:mt-0 md:flex md:w-auto md:border-0 md:pt-0 items-center md:gap-1 md:opacity-0 md:group-hover:opacity-100 md:focus-within:opacity-100 md:has-[:focus-visible]:opacity-100 transition-opacity shrink-0`}>
        <button
          onClick={e => { e.stopPropagation(); onHistory(tx); }}
          className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs min-[360px]:px-2 min-[360px]:text-sm md:min-h-0 md:p-1.5 text-quantum-fgMuted hover:text-quantum-accent hover:bg-quantum-accentDim rounded-lg transition-colors"
          title="Histórico"
          aria-label={`Ver histórico da movimentação ${tx.description || 'sem descrição'}`}
        >
          <History className="w-3.5 h-3.5" />
          <span className="md:hidden">Histórico</span>
        </button>
        <button
          onClick={e => { e.stopPropagation(); onEdit(tx); }}
          className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs min-[360px]:px-2 min-[360px]:text-sm md:min-h-0 md:p-1.5 text-quantum-fgMuted hover:text-quantum-accent hover:bg-quantum-accentDim rounded-lg transition-colors"
          title="Editar (E)"
          aria-label={`Editar movimentação ${tx.description || 'sem descrição'}`}
        >
          <Edit3 className="w-3.5 h-3.5" />
          <span className="md:hidden">Editar</span>
        </button>
        <button
          onClick={e => { e.stopPropagation(); onDelete(tx); }}
          className="inline-flex min-h-11 items-center gap-1.5 px-1 text-xs min-[360px]:px-2 min-[360px]:text-sm md:min-h-0 md:p-1.5 text-quantum-fgMuted hover:text-quantum-red hover:bg-quantum-redDim rounded-lg transition-colors"
          title="Apagar (Del)"
          aria-label={`Excluir movimentação ${tx.description || 'sem descrição'}`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span className="md:hidden">Excluir</span>
        </button>
      </div>
    </motion.div>
  );
});

TransactionRow.displayName = 'TransactionRow';
