// src/features/transactions/components/TransactionBulkActions.tsx
// Barra de ações em lote: seleção múltipla, bulk update (re-categorizar), confirmação de exclusão
import { useId, useMemo, useRef } from 'react';
import CategoryOptions from '../../../shared/components/CategoryOptions';
import type { GroupedCategoryLike } from '../../../shared/data/categoryCatalog';
import { totalsText } from './TransactionSummary';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Trash2, CheckSquare, Tag, X, Check,
  ShieldAlert, AlertTriangle,
} from 'lucide-react';
import { directionLabel, type Direction } from '../../../utils/categoryDirection';
import type { Debt } from '../../../hooks/useDebts';
import { DebtSelect } from '../../debts/DebtLinkField';
import { linkBlocker, linkableDebts, type LinkablePayment } from '../../debts/debtLinks';
import type { Transaction } from '../../../shared/types/transaction';

/** Quem usa teclado ou leitor de tela cai direto na pergunta, na opção segura. */
const focusOnOpen = (button: HTMLButtonElement | null) => button?.focus();

interface TransactionBulkActionsProps {
  selected: Set<string>;
  transactions: Transaction[];
  filtered: Transaction[];
  /** Categorias que servem para pelo menos um dos lançamentos selecionados. */
  categoryOptions: string[];
  /** Categorias da pessoa, para separar as opções por grupo. */
  categoryGroups?: ReadonlyArray<GroupedCategoryLike>;
  /** Quantos dos selecionados são do tipo da categoria escolhida e vão recebê-la. */
  targetCount: number;
  /** Lado que recebe a categoria, quando ela não serve para a seleção inteira. */
  targetDirection: Direction | null;
  allFilteredSelected: boolean;
  allTransactionsSelected: boolean;
  canExpandSelection: boolean;
  batchAction: 'delete' | 'recategorize' | null;
  setBatchAction: (a: 'delete' | 'recategorize' | null | ((prev: 'delete' | 'recategorize' | null) => 'delete' | 'recategorize' | null)) => void;
  confirmDelete: boolean;
  setConfirmDelete: (v: boolean) => void;
  newCat: string;
  setNewCat: (v: string) => void;
  /** Dívidas da pessoa e as saídas selecionadas que podem abater uma delas. */
  debts?: readonly Debt[];
  payments: readonly LinkablePayment[];
  debtId: string;
  setDebtId: (id: string) => void;
  isBulkUpdating: boolean;
  isUndoing: boolean;
  hasOnBulkUpdate: boolean;
  onBatchDelete: () => Promise<void>;
  onClearSelected: () => void;
  onSelectAllTransactions: () => void;
  onApplyRecategorize: () => void;
}

export function TransactionBulkActions({
  selected,
  transactions,
  filtered,
  categoryOptions,
  categoryGroups,
  targetCount,
  targetDirection,
  allFilteredSelected,
  allTransactionsSelected,
  canExpandSelection,
  batchAction,
  setBatchAction,
  confirmDelete,
  setConfirmDelete,
  newCat,
  setNewCat,
  debts = [],
  payments,
  debtId,
  setDebtId,
  isBulkUpdating,
  isUndoing,
  hasOnBulkUpdate,
  onBatchDelete,
  onClearSelected,
  onSelectAllTransactions,
  onApplyRecategorize,
}: TransactionBulkActionsProps) {
  const debtFieldId = useId();
  const deleteRef = useRef<HTMLButtonElement>(null);
  const selectedTotals = useMemo(
    () => (selected.size > 0 ? totalsText(transactions.filter(tx => selected.has(tx.id))) : ''),
    [transactions, selected],
  );
  // Um lançamento só não é «tudo», mesmo que o período tenha apenas ele.
  const everything = allTransactionsSelected && selected.size > 1;
  const partial = targetDirection !== null;
  const countOf = (count: number, direction: Direction) =>
    `${count === 1 ? 'a' : `as ${count}`} ${direction === 'entrada' ? 'entrada' : 'saída'}${count === 1 ? '' : 's'}`;
  const debtOptions = linkableDebts(debts);
  const debt = debtOptions.find(d => d.id === debtId);
  const abates = debt ? payments.filter(p => linkBlocker(debt, p) === null).length : 0;
  const leftCount = selected.size - targetCount;
  return (
    <AnimatePresence>
      {selected.size > 0 && (
        <motion.div
          initial={{ height: 0, opacity: 0 }}
          animate={{ height: 'auto', opacity: 1 }}
          exit={{ height: 0, opacity: 0 }}
          className="overflow-hidden border-b border-quantum-accent/20 bg-quantum-accentDim/50"
        >
          <div className="px-4 py-3 space-y-3 select-none">
            <div className="flex flex-wrap items-center gap-2">
              <div className="flex items-center gap-2">
                <CheckSquare className="w-4 h-4 text-quantum-accent" />
                <span className="text-sm font-semibold text-quantum-fg">
                  {selected.size} selecionada{selected.size > 1 ? 's' : ''}
                </span>
                {allTransactionsSelected && (
                  <span className="text-xs px-2 py-0.5 bg-quantum-accent/20 border border-quantum-accent/30 text-quantum-accent rounded-full font-semibold">
                    TODOS os {transactions.length}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap gap-2 ml-2">
                <button
                  ref={deleteRef}
                  onClick={() => { setBatchAction('delete'); setConfirmDelete(true); }}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-quantum-redDim border border-quantum-red/30 text-quantum-red rounded-xl text-xs font-semibold hover:bg-quantum-red/20 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Apagar {selected.size}
                </button>

                <button
                  onClick={() => setBatchAction(a => a === 'recategorize' ? null : 'recategorize')}
                  disabled={isBulkUpdating || isUndoing}
                  aria-expanded={batchAction === 'recategorize'}
                  className={`flex items-center gap-1.5 px-3 py-1.5 border rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 disabled:cursor-not-allowed ${
                    batchAction === 'recategorize'
                      ? 'bg-quantum-goldDim border-quantum-gold/30 text-quantum-gold'
                      : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/30'
                  }`}
                >
                  <Tag className="w-3.5 h-3.5" /> Re-categorizar
                </button>

                <button
                  onClick={onClearSelected}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted rounded-xl text-xs font-semibold hover:text-quantum-fg transition-colors"
                >
                  <X className="w-3.5 h-3.5" /> Limpar
                </button>
              </div>
            </div>

            <p className="text-sm font-medium text-quantum-fg">{selectedTotals}</p>

            {/* Select all banner */}
            <AnimatePresence>
              {canExpandSelection && allFilteredSelected && !allTransactionsSelected && transactions.length > filtered.length && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: 'auto' }}
                  exit={{ opacity: 0, height: 0 }}
                  className="overflow-hidden"
                >
                  <div className="flex flex-wrap items-center gap-3 px-3 py-2.5 bg-quantum-bg/60 border border-quantum-accent/15 rounded-xl">
                    <ShieldAlert className="w-4 h-4 text-quantum-accent shrink-0" />
                    <span className="text-xs text-quantum-fgMuted flex-1">
                      Todos os <strong className="text-quantum-fg">{filtered.length}</strong> lançamentos visíveis estão selecionados.
                    </span>
                    <button
                      onClick={onSelectAllTransactions}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-quantum-accentDim border border-quantum-accent/30 text-quantum-accent rounded-lg text-xs font-semibold hover:bg-quantum-accent/20 transition-colors shrink-0"
                    >
                      <CheckSquare className="w-3.5 h-3.5" />
                      Selecionar todos os {transactions.length} lançamentos
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Delete confirmation */}
            <AnimatePresence>
              {batchAction === 'delete' && confirmDelete && (
                <motion.div
                  role="alertdialog"
                  aria-label="Confirmar exclusão das movimentações selecionadas"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className={`p-3 border rounded-xl space-y-2.5 ${
                    everything
                      ? 'bg-red-950/40 border-red-500/50'
                      : 'bg-quantum-redDim border-quantum-red/30'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <AlertTriangle className={`w-4 h-4 shrink-0 mt-0.5 ${everything ? 'text-red-400' : 'text-quantum-red'}`} />
                    <div className="flex-1 min-w-0">
                      {everything ? (
                        <p className="text-xs text-red-300 font-semibold leading-relaxed">
                          Atenção: vai excluir <strong className="text-red-200">TODOS os {selected.size} lançamentos deste período</strong>. Eles saem da lista e dos totais, e não dá para desfazer por aqui.
                        </p>
                      ) : (
                        <p className="text-xs text-quantum-fg leading-relaxed">
                          Excluir <strong>{selected.size} {selected.size === 1 ? 'lançamento' : 'lançamentos'}</strong>? {selected.size === 1 ? 'Ele sai' : 'Eles saem'} da lista e dos totais, e não dá para desfazer por aqui.
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex gap-2 justify-end">
                    <button
                      ref={focusOnOpen}
                      onClick={() => { setBatchAction(null); setConfirmDelete(false); deleteRef.current?.focus(); }}
                      className="px-3 py-1.5 bg-quantum-bgSecondary border border-quantum-border rounded-lg text-xs text-quantum-fgMuted hover:text-quantum-fg font-semibold"
                    >
                      Cancelar
                    </button>
                    <button
                      onClick={() => void onBatchDelete()}
                      className={`flex items-center gap-1.5 px-4 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                        everything
                          ? 'bg-red-600 hover:bg-red-500 text-white'
                          : 'bg-quantum-red hover:bg-red-600 text-white'
                      }`}
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      {everything ? 'Apagar TUDO' : `Confirmar Apagar ${selected.size}`}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>

            {/* Recategorize panel */}
            <AnimatePresence>
              {batchAction === 'recategorize' && (
                <motion.div
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                  className="flex flex-wrap items-center gap-3 p-3 bg-quantum-goldDim border border-quantum-gold/30 rounded-xl"
                >
                  <Tag className="w-4 h-4 text-quantum-gold shrink-0" />
                  <span className="text-xs text-quantum-fg">
                    Mover <strong>{targetCount}</strong>{partial ? ` de ${selected.size}` : ''} transações para:
                  </span>
                  <select
                    value={newCat}
                    onChange={e => setNewCat(e.target.value)}
                    aria-label="Selecionar nova categoria"
                    className="input-quantum py-1.5 text-xs flex-1 min-w-[160px]"
                  >
                    <CategoryOptions names={categoryOptions} categories={categoryGroups} />
                  </select>
                  {targetDirection !== null && (
                    <p role="status" className="basis-full text-xs text-quantum-fgMuted">
                      «{newCat}» é categoria de {directionLabel(targetDirection)}: vai só para {countOf(targetCount, targetDirection)}. {leftCount === 1 ? 'O outro lançamento continua' : `Os outros ${leftCount} lançamentos continuam`} como {leftCount === 1 ? 'está' : 'estão'} e {leftCount === 1 ? 'segue selecionado' : 'seguem selecionados'}.
                    </p>
                  )}
                  {payments.length > 0 && debtOptions.length > 0 && (
                    <div className="basis-full space-y-1.5">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                        <label htmlFor={debtFieldId} className="text-xs text-quantum-fg">É pagamento de financiamento ou empréstimo?</label>
                        <DebtSelect id={debtFieldId} debts={debtOptions} value={debt ? debtId : ''} onChange={setDebtId} className="input-quantum min-w-[160px] flex-1 py-1.5 text-xs" />
                      </div>
                      {debt && (
                        <p role="status" className="text-xs text-quantum-fgMuted">
                          {abates === 0 ? `Nenhum dos selecionados abate ${debt.name}: são de antes do cadastro da dívida ou menores que a parcela. Só a categoria muda.`
                            : `${abates === selected.size ? (abates === 1 ? 'O lançamento abate' : `Os ${abates} lançamentos abatem`) : `${abates} de ${selected.size} ${abates === 1 ? 'abate' : 'abatem'}`} o saldo de ${debt.name}, se ainda não ${abates === 1 ? 'pagou' : 'pagaram'} outra conta ou dívida.`}
                        </p>
                      )}
                    </div>
                  )}
                  <div className="flex gap-2 shrink-0">
                    <button onClick={() => setBatchAction(null)} className="px-3 py-1.5 bg-quantum-bgSecondary border border-quantum-border rounded-lg text-xs text-quantum-fgMuted font-semibold hover:text-quantum-fg">
                      Cancelar
                    </button>
                    <button
                      onClick={onApplyRecategorize}
                      disabled={isBulkUpdating || isUndoing || !hasOnBulkUpdate}
                      className="flex items-center gap-1.5 px-3 py-1.5 bg-quantum-gold text-quantum-bg rounded-lg text-xs font-semibold hover:opacity-90 transition-opacity disabled:opacity-50 disabled:cursor-not-allowed"
                    >
                      {(isBulkUpdating || isUndoing)
                        ? <><span className="w-3.5 h-3.5 border-2 border-quantum-bg/40 border-t-quantum-bg rounded-full animate-spin inline-block" /> Processando...</>
                        : <><Check className="w-3.5 h-3.5" /> {partial ? `Aplicar em ${targetCount}` : 'Aplicar'}</>
                      }
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
