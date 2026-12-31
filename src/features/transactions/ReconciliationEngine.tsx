/**
 * ReconciliationEngine.tsx — Motor de Reconciliação "Tinder Financeiro"
 */
import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  ArrowLeft, Trash2, CheckCircle2, GitMerge,
  Zap, ShieldCheck, ChevronRight, Sparkles,
} from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isIncome as checkIncome, isExpense as checkExpense } from '../../utils/transactionUtils';
import { fromCentavos } from '../../shared/types/money';
import { getCategoryBadgeClass, MUTED_CATEGORY_BADGE_CLASS } from '../../shared/lib/categoryStyles';

// ─── Types ────────────────────────────────────────────────────────────────────
type HintDir = 'left' | 'right' | 'down' | null;
type ExitDir  = 'left' | 'right' | 'down';

interface ImportTransaction extends Transaction {
  _aiCategorized?: boolean;
}

interface ResolvedTransaction extends ImportTransaction {
  _reconciled?: boolean;
  _mergedWith?: string;
}

interface Stats {
  approved:  number;
  merged:    number;
  discarded: number;
}

export type MergeCandidateInfo = {
  transaction:     Transaction;
  dayDiff:         number;
  pctDiff:         number;
  confidenceLabel: 'Exato' | 'Alto' | 'Médio';
  reasons:         string[];
} | null;

interface Props {
  queue:                ImportTransaction[];
  existingTransactions: Transaction[];
  onComplete:           (resolved: ResolvedTransaction[]) => void;
  onCancel:             () => void;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────
const fmtBRL = (v: number) =>
  `R$ ${v.toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

const fmtDate = (iso: string | undefined): string => {
  if (!iso) return '–';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
};

const catClass = (cat: string | undefined): string =>
  getCategoryBadgeClass(cat, MUTED_CATEGORY_BADGE_CLASS);

// ─── Lógica de Merge ──────────────────────────────────────────────────────────
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
function parseISODate(raw: string | undefined): Date | null {
  if (!raw || !ISO_DATE_RE.test(raw)) return null;
  const d = new Date(`${raw}T00:00:00Z`);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Entrada nunca é a mesma coisa que saída, mesmo com valor e data iguais. */
const isOpposite = (a: Transaction, b: Transaction): boolean =>
  (checkIncome(a.type) && checkExpense(b.type)) || (checkExpense(a.type) && checkIncome(b.type));

/**
 * Lançamentos já gravados que podem ser esta linha do extrato, do mais provável
 * para o menos: valor exato, mesmo tipo, data mais próxima e valor mais próximo.
 * `taken` são os que outra linha do mesmo arquivo já conciliou.
 */
export function rankMergeCandidates(
  tx: Transaction, existing: Transaction[], taken: ReadonlySet<string> = new Set(),
): NonNullable<MergeCandidateInfo>[] {
  if (!existing?.length) return [];
  const txDate  = parseISODate(tx.date);
  const txValue = getTransactionAbsCentavos(tx);
  if (!txDate || !txValue) return [];

  const found: NonNullable<MergeCandidateInfo>[] = [];
  const seen = new Set<string>();
  for (const ex of existing) {
    if (taken.has(ex.id) || seen.has(ex.id) || isOpposite(tx, ex)) continue;
    const exDate  = parseISODate(ex.date);
    if (!exDate) continue;
    const exValue = getTransactionAbsCentavos(ex);
    const dayDiff = Math.abs((txDate.getTime() - exDate.getTime()) / 86_400_000);
    if (dayDiff > 3) continue;
    const pctDiff = Math.abs(txValue - exValue) / Math.max(txValue, 0.01);
    if (pctDiff <= 0.01) {
      const reasons: string[] = [
        pctDiff === 0 ? 'Valor exato' : 'Valor compatível',
        dayDiff === 0 ? 'Data igual'  : `Data próxima: ${Math.round(dayDiff)} dia(s)`,
      ];
      const confidenceLabel: 'Exato' | 'Alto' | 'Médio' =
        dayDiff === 0 && pctDiff === 0 ? 'Exato' :
        dayDiff <= 1                   ? 'Alto'  : 'Médio';
      seen.add(ex.id);
      found.push({ transaction: ex, dayDiff, pctDiff, confidenceLabel, reasons });
    }
  }
  const sameType = (c: NonNullable<MergeCandidateInfo>) => (c.transaction.type === tx.type ? 0 : 1);
  return found.sort((a, b) =>
    Number(a.pctDiff !== 0) - Number(b.pctDiff !== 0)
    || sameType(a) - sameType(b)
    || a.dayDiff - b.dayDiff
    || a.pctDiff - b.pctDiff
    || a.transaction.id.localeCompare(b.transaction.id));
}

export function findMergeCandidate(
  tx: Transaction, existing: Transaction[], taken?: ReadonlySet<string>,
): MergeCandidateInfo {
  return rankMergeCandidates(tx, existing, taken)[0] ?? null;
}

// ─── Animation variants ───────────────────────────────────────────────────────
const CARD_ENTER  = { opacity: 0, scale: 0.88, y: 40 };
const CARD_CENTER = { opacity: 1, scale: 1, y: 0, transition: { type: 'spring' as const, stiffness: 340, damping: 28 } };
const exitVariant = (dir: ExitDir) =>
  dir === 'right' ? { x: 720,  opacity: 0, rotate: 22,  transition: { type: 'spring' as const, stiffness: 320, damping: 26 } } :
  dir === 'down'  ? { y: 200,  opacity: 0, scale: 0.75, transition: { type: 'spring' as const, stiffness: 320, damping: 26 } } :
                    { x: -720, opacity: 0, rotate: -22, transition: { type: 'spring' as const, stiffness: 320, damping: 26 } };

// ─── DoneScreen ───────────────────────────────────────────────────────────────
interface DoneScreenProps {
  stats:     Stats;
  onConfirm: () => void;
  onCancel:  () => void;
}
function DoneScreen({ stats, onConfirm, onCancel }: DoneScreenProps) {
  const confirmRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const id = setTimeout(() => confirmRef.current?.focus(), 0);
    return () => clearTimeout(id);
  }, []);
  return (
    <motion.div
      initial={{ opacity: 0, scale: 0.9 }}
      animate={{ opacity: 1, scale: 1 }}
      transition={{ type: 'spring', stiffness: 340, damping: 28 }}
      className="flex flex-col items-center gap-6 text-center max-w-sm"
    >
      <div className="relative">
        <div className="hidden absolute inset-0 bg-emerald-500/20 rounded-full blur-3xl animate-pulse" />
        <CheckCircle2 className="w-20 h-20 text-emerald-400 relative z-10" />
      </div>
      <div>
        <h2 className="text-2xl font-semibold text-quantum-fg mb-2">Reconciliação Concluída</h2>
        <p className="text-sm text-quantum-fgMuted">Todas as transações foram classificadas.</p>
      </div>

      <div className="grid grid-cols-3 gap-3 w-full">
        {([
          { label: 'Aprovadas',   value: stats.approved,  color: 'text-emerald-400 border-emerald-500/25 bg-emerald-500/8' },
          { label: 'Conciliadas', value: stats.merged,    color: 'text-quantum-accent    border-quantum-accent/25    bg-quantum-accent/8'    },
          { label: 'Descartadas', value: stats.discarded, color: 'text-quantum-fgMuted   border-quantum-border       bg-quantum-bg'       },
        ] as const).map(({ label, value, color }) => (
          <div key={label} className={`rounded-xl border p-4 ${color}`}>
            <p className="text-2xl font-semibold font-mono">{value}</p>
            <p className="text-xs mt-1 opacity-80">{label}</p>
          </div>
        ))}
      </div>

      <div className="flex flex-col gap-3 w-full">
        <motion.button
          ref={confirmRef}
          whileHover={{ scale: 1.02 }}
          whileTap={{ scale: 0.98 }}
          onClick={onConfirm}
          className="w-full flex items-center justify-center gap-2 py-3.5 bg-quantum-accent text-[var(--q-on-accent)] hover:bg-quantum-accent/90 rounded-xl font-semibold text-sm transition-colors"
        >
          <Zap className="w-4 h-4" />
          Salvar {stats.approved + stats.merged} transações no Cofre
          <ChevronRight className="w-4 h-4" />
        </motion.button>
        <button
          onClick={onCancel}
          className="text-xs text-quantum-fgMuted hover:text-quantum-fg transition-colors py-2"
        >
          Cancelar e descartar tudo
        </button>
      </div>
    </motion.div>
  );
}

// ─── Componente Principal ─────────────────────────────────────────────────────
export default function ReconciliationEngine({
  queue:       initialQueue,
  existingTransactions,
  onComplete,
  onCancel,
}: Props) {
  const [queue,    setQueue]    = useState<ImportTransaction[]>(() => [...(initialQueue ?? [])]);
  const [resolved, setResolved] = useState<ResolvedTransaction[]>([]);
  const [stats,    setStats]    = useState<Stats>({ approved: 0, merged: 0, discarded: 0 });
  const [isDone,   setIsDone]   = useState(false);
  const [hint,     setHint]     = useState<HintDir>(null);

  const exitDirRef   = useRef<ExitDir>('left');
  const total        = useRef(initialQueue?.length ?? 0);
  const containerRef = useRef<HTMLDivElement>(null);
  const cancelBtnRef = useRef<HTMLButtonElement>(null);

  const advance = useCallback((dir: ExitDir, _tx: Transaction, replacement: ResolvedTransaction | null = null) => {
    exitDirRef.current = dir;
    setResolved(prev => replacement ? [...prev, replacement] : prev);
    setQueue(prev => {
      const next = prev.slice(1);
      if (next.length === 0) {
        setTimeout(() => setIsDone(true), 350);
      }
      return next;
    });
  }, []);

  const handleApprove = useCallback(() => {
    const tx = queue[0];
    if (!tx) return;
    setStats(s => ({ ...s, approved: s.approved + 1 }));
    advance('left', tx, tx);
  }, [queue, advance]);

  // Aprova de uma vez tudo o que ainda está na fila, como lançamentos novos.
  // A gravação continua exigindo o clique em "Salvar" na tela final.
  const handleApproveAll = useCallback(() => {
    if (queue.length === 0) return;
    const pending = queue;
    exitDirRef.current = 'left';
    setStats(s => ({ ...s, approved: s.approved + pending.length }));
    setResolved(prev => [...prev, ...pending]);
    setQueue([]);
    setIsDone(true);
  }, [queue]);

  // Um lançamento já gravado responde por uma linha só: duas compras iguais no
  // extrato são duas compras, e a segunda não pode sumir dentro da primeira.
  const candidates = useMemo(() => {
    const tx = queue[0] ?? null;
    const taken = new Set(resolved.filter(r => r._reconciled).map(r => r.id));
    return tx ? rankMergeCandidates(tx, existingTransactions, taken) : [];
  }, [queue, existingTransactions, resolved]);
  // Vale só para a linha em que foi escolhida; a próxima volta ao mais provável.
  const [choice, setChoice] = useState<{ rowId: string; index: number }>({ rowId: '', index: 0 });
  const choiceIndex = choice.rowId === queue[0]?.id ? choice.index : 0;
  const mergeCandidate = candidates[choiceIndex] ?? null;

  const handleMerge = useCallback(() => {
    const tx = queue[0];
    if (!tx) return;

    const candidate = mergeCandidate;
    if (candidate) {
      const merged: ResolvedTransaction = {
        ...candidate.transaction,
        description: candidate.transaction.description || tx.description,
        category:    candidate.transaction.category    || tx.category,
        // Quem comprou e como pagou só a fatura sabe: vão para o lançamento que já existia.
        ...(tx.cardFinal   ? { cardFinal:   tx.cardFinal }   : {}),
        ...(tx.cardHolder  ? { cardHolder:  tx.cardHolder }  : {}),
        ...(tx.cardChannel ? { cardChannel: tx.cardChannel } : {}),
        _reconciled: true,
        _mergedWith: tx.id,
      };
      setStats(s => ({ ...s, merged: s.merged + 1 }));
      toast.success(`Conciliado: ${candidate.transaction.description?.substring(0, 30)}`, { icon: '🔗', duration: 2500 });
      advance('right', tx, merged);
    } else {
      toast(`Sem correspondência — aprovado como novo.`, { icon: '➕', duration: 2500 });
      setStats(s => ({ ...s, approved: s.approved + 1 }));
      advance('right', tx, tx);
    }
  }, [queue, mergeCandidate, advance]);

  const handleDiscard = useCallback(() => {
    const tx = queue[0];
    if (!tx) return;
    setStats(s => ({ ...s, discarded: s.discarded + 1 }));
    advance('down', tx, null);
  }, [queue, advance]);

  const handleKeyDown = useCallback((e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') { e.preventDefault(); onCancel(); return; }
    if (e.key === 'Tab') {
      if (!containerRef.current) return;
      const focusable = Array.from(
        containerRef.current.querySelectorAll<HTMLElement>(
          'button:not([disabled]),[href],input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'
        )
      ).filter(el => !el.closest('[aria-hidden="true"]'));
      if (focusable.length === 0) return;
      const first = focusable[0]!;
      const last  = focusable[focusable.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last)  { e.preventDefault(); first.focus(); }
      }
      return;
    }
    const target = e.target as HTMLElement;
    if (
      target.tagName === 'INPUT' ||
      target.tagName === 'TEXTAREA' ||
      target.tagName === 'SELECT' ||
      target.isContentEditable
    ) return;
    if (isDone) return;
    if (e.key === 'ArrowLeft')                            { e.preventDefault(); handleApprove(); }
    else if (e.key === 'ArrowRight')                      { e.preventDefault(); handleMerge();   }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); handleDiscard(); }
  }, [isDone, handleApprove, handleMerge, handleDiscard, onCancel]);

  useEffect(() => {
    const trigger = document.activeElement as HTMLElement | null;
    return () => { trigger?.focus(); };
  }, []);

  useEffect(() => {
    const id = setTimeout(() => cancelBtnRef.current?.focus(), 0);
    return () => clearTimeout(id);
  }, []);

  const card      = queue[0] ?? null;
  const remaining = queue.length;
  const done      = total.current - remaining;
  const progress    = total.current > 0 ? (done / total.current) * 100 : 0;
  const progressMax = Math.max(total.current, 1);
  const progressNow = Math.min(done, progressMax);
  const isIncome    = checkIncome(card?.type ?? '');

  return (
    <motion.div
      ref={containerRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby="recon-title"
      onKeyDown={handleKeyDown}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.2 }}
      className="fixed inset-0 z-[60] bg-quantum-bg/90 backdrop-blur-2xl flex flex-col items-center justify-center p-4 overflow-hidden"
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden" aria-hidden="true">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-quantum-accent/5 rounded-full blur-[100px]" />
        <div className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-quantum-bgSecondary rounded-full blur-[100px]" />
      </div>

      <div className="relative z-10 w-full max-w-sm flex flex-col items-center gap-6">
        <div className="w-full space-y-2">
          <div className="flex items-center justify-between text-xs">
            <div className="flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-quantum-accent" />
              <span id="recon-title" className="font-semibold text-quantum-fg text-xs">Reconciliação</span>
            </div>
            <span className="font-mono text-quantum-fgMuted">
              <span className="text-quantum-fg font-semibold">{done}</span> / {total.current}
            </span>
          </div>
          <div
            className="w-full h-1 bg-quantum-bgSecondary rounded-full overflow-hidden"
            role="progressbar"
            aria-label="Progresso da reconciliação"
            aria-valuemin={0}
            aria-valuemax={progressMax}
            aria-valuenow={progressNow}
          >
            <motion.div
              className="h-full bg-quantum-accent rounded-full"
              animate={{ width: `${progress}%` }}
              transition={{ type: 'spring', stiffness: 200, damping: 28 }}
            />
          </div>
        </div>

        <div className="relative w-full" style={{ minHeight: 280 }}>
          {remaining > 1 && (
            <div
              className="absolute inset-x-4 -bottom-3 h-full rounded-xl bg-quantum-bgSecondary/40 border border-quantum-border"
              style={{ zIndex: 0 }}
              aria-hidden="true"
            />
          )}

          <AnimatePresence>
            {hint === 'left'  && <motion.div key="hint-left"  aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 rounded-xl border-2 border-emerald-400/60 bg-emerald-500/5 pointer-events-none z-20" />}
            {hint === 'right' && <motion.div key="hint-right" aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 rounded-xl border-2 border-quantum-accent/60    bg-quantum-accent/5    pointer-events-none z-20" />}
            {hint === 'down'  && <motion.div key="hint-down"  aria-hidden="true" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="absolute inset-0 rounded-xl border-2 border-red-400/60     bg-red-500/5     pointer-events-none z-20" />}
          </AnimatePresence>

          <AnimatePresence mode="wait" custom={exitDirRef}>
            {card && !isDone && (
              <motion.div
                key={card.id}
                initial={CARD_ENTER}
                animate={CARD_CENTER}
                exit={exitVariant(exitDirRef.current)}
                className="relative z-10 w-full bg-quantum-card border border-quantum-border rounded-xl p-4 shadow-xl"
              >
                <div className="flex items-center justify-between mb-5">
                  <div className="flex items-center gap-2">
                    <span className={`inline-flex items-center gap-1 px-3 py-1 rounded-xl border text-xs font-semibold ${catClass(card.category)}`}>
                      {card.category ?? 'Diversos'}
                    </span>
                    {card._aiCategorized && (
                      <span
                        className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-quantum-accent/10 border border-quantum-accent/25 text-quantum-accent text-xs font-semibold"
                        title="Categoria sugerida pela IA"
                      >
                        <Sparkles className="w-2.5 h-2.5" />
                        IA
                      </span>
                    )}
                  </div>
                  <span className="text-xs font-mono text-quantum-fgMuted">
                    {(card as ImportTransaction & { source?: string }).source?.toUpperCase() ?? 'IMPORT'}
                  </span>
                </div>
                <div className="mb-3">
                  <p className="text-xl font-semibold text-quantum-fg leading-tight line-clamp-3" title={card.description}>
                    {card.description}
                  </p>
                </div>

                {mergeCandidate ? (
                  <div
                    className="mb-4 rounded-xl border border-quantum-accent/20 bg-quantum-accent/5 p-3 space-y-1.5"
                    aria-label={`Correspondência encontrada: ${mergeCandidate.transaction.description}, confiança ${mergeCandidate.confidenceLabel}`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-semibold text-quantum-accent">
                        Correspondência
                      </span>
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded-lg border ${
                        mergeCandidate.confidenceLabel === 'Exato'
                          ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                          : mergeCandidate.confidenceLabel === 'Alto'
                          ? 'text-quantum-accent    border-quantum-accent/30    bg-quantum-accent/10'
                          : 'text-amber-400   border-amber-500/30   bg-amber-500/10'
                      }`}>
                        {mergeCandidate.confidenceLabel}
                      </span>
                    </div>
                    <p
                      className="text-sm font-semibold text-quantum-fg line-clamp-1"
                      title={mergeCandidate.transaction.description}
                    >
                      {mergeCandidate.transaction.description}
                    </p>
                    <div className="flex items-center justify-between text-xs text-quantum-fgMuted">
                      <span>{fmtDate(mergeCandidate.transaction.date)}</span>
                      <span className="font-mono">
                        {fmtBRL(fromCentavos(getTransactionAbsCentavos(mergeCandidate.transaction)))}
                      </span>
                    </div>
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {mergeCandidate.reasons.map(r => (
                        <span
                          key={r}
                          className="text-xs px-1.5 py-0.5 rounded-md bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted"
                        >
                          {r}
                        </span>
                      ))}
                    </div>
                    {candidates.length > 1 && (
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-xs text-quantum-fgMuted">
                        <span role="status">{`Há ${candidates.length} lançamentos parecidos. Este é o ${choiceIndex + 1}º.`}</span>
                        <button
                          type="button"
                          onClick={() => setChoice({ rowId: card.id, index: (choiceIndex + 1) % candidates.length })}
                          className="min-h-11 rounded-lg px-2 font-semibold text-quantum-accent hover:bg-quantum-accent/10"
                        >
                          Ver outro
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div
                    className="mb-4 rounded-xl border border-quantum-border bg-quantum-bg p-3"
                    aria-label="Sem correspondência encontrada; será importada como nova se aprovada"
                  >
                    <p className="text-xs text-quantum-fgMuted leading-relaxed">
                      Sem correspondência provável encontrada. Se aprovada, será importada como nova.
                    </p>
                  </div>
                )}

                <div className="flex flex-wrap items-end justify-between gap-y-3 gap-x-2 mt-2">
                  <div className="shrink-0">
                    <p className="text-xs text-quantum-fgMuted mb-1">Data</p>
                    <p className="text-sm font-mono font-semibold text-quantum-fg">{fmtDate(card.date)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-quantum-fgMuted mb-1">Valor</p>
                    <p
                      className={`text-xl sm:text-2xl font-semibold font-mono leading-none pb-1 pr-1 ${isIncome ? 'text-emerald-400' : 'text-red-400'}`}
                      style={{ textShadow: isIncome ? '0 0 20px rgba(52,211,153,0.5)' : '0 0 20px rgba(248,113,113,0.5)' }}
                    >
                      {`${isIncome ? '+' : '-'}${fmtBRL(fromCentavos(getTransactionAbsCentavos(card)))}`}
                    </p>
                  </div>
                </div>
              </motion.div>
            )}
          </AnimatePresence>

          {queue.length === 0 && !isDone && (
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="w-8 h-8 border-2 border-quantum-accent/40 border-t-quantum-accent/30 rounded-full animate-spin" />
            </div>
          )}
        </div>

        <AnimatePresence>
          {isDone && (
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ type: 'spring', stiffness: 340, damping: 28, delay: 0.1 }}
              className="w-full"
            >
              <DoneScreen
                stats={stats}
                onConfirm={() => onComplete(resolved)}
                onCancel={onCancel}
              />
            </motion.div>
          )}
        </AnimatePresence>

        {!isDone && card && (
          <div className="sr-only" aria-live="polite" aria-atomic="true">
            {`Transação ${done + 1} de ${total.current}: ${card.description}, ${isIncome ? '+' : '-'}${fmtBRL(fromCentavos(getTransactionAbsCentavos(card)))}`}
          </div>
        )}

        {!isDone && card && (
          <motion.div
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="flex items-center gap-2 sm:gap-4 w-full"
          >
            <motion.button
              whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.94 }}
              onClick={handleApprove}
              onMouseEnter={() => setHint('left')}
              onMouseLeave={() => setHint(null)}
              aria-keyshortcuts="ArrowLeft"
              className="flex-1 min-w-0 flex flex-col items-center gap-1.5 py-3.5 px-2 sm:px-5 bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/25 rounded-xl text-emerald-400 transition-colors"
              title="Aprovar como Nova (←)"
            >
              <ArrowLeft className="w-5 h-5" />
              <span className="truncate w-full text-center text-xs font-semibold">Aprovar</span>
              <kbd className="hidden sm:inline text-xs text-emerald-600 font-mono">←</kbd>
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.94 }}
              onClick={handleDiscard}
              onMouseEnter={() => setHint('down')}
              onMouseLeave={() => setHint(null)}
              aria-keyshortcuts="Delete Backspace"
              className="flex flex-col items-center gap-1.5 py-3.5 px-3 sm:px-5 bg-quantum-bgSecondary/60 hover:bg-red-500/10 border border-quantum-border hover:border-red-500/25 rounded-xl text-quantum-fgMuted hover:text-red-400 transition-colors"
              title="Ignorar / Descartar (Del)"
            >
              <Trash2 className="w-4 h-4" />
              <span className="truncate w-full text-center text-xs font-semibold">Ignorar</span>
              <kbd className="hidden sm:inline text-xs font-mono opacity-50">Del</kbd>
            </motion.button>

            <motion.button
              whileHover={{ scale: 1.06 }} whileTap={{ scale: 0.94 }}
              onClick={handleMerge}
              onMouseEnter={() => setHint('right')}
              onMouseLeave={() => setHint(null)}
              aria-keyshortcuts="ArrowRight"
              className="flex-1 min-w-0 flex flex-col items-center gap-1.5 py-3.5 px-2 sm:px-5 bg-quantum-accent/10 hover:bg-quantum-accent/20 border border-quantum-accent/25 rounded-xl text-quantum-accent transition-colors"
              title="Merge / Conciliar (→)"
            >
              <GitMerge className="w-5 h-5" />
              <span className="truncate w-full text-center text-xs font-semibold">Conciliar</span>
              <kbd className="hidden sm:inline text-xs text-quantum-accent font-mono">→</kbd>
            </motion.button>
          </motion.div>
        )}

        {!isDone && card && remaining > 1 && (
          <button
            type="button"
            onClick={handleApproveAll}
            className="w-full flex items-center justify-center gap-2 py-2.5 px-4 bg-emerald-500/5 hover:bg-emerald-500/15 border border-emerald-500/25 rounded-xl text-emerald-400 text-xs font-semibold transition-colors"
          >
            <CheckCircle2 className="w-4 h-4" />
            Aprovar todas ({remaining} restantes)
          </button>
        )}

        {!isDone && (
          <button
            ref={cancelBtnRef}
            onClick={onCancel}
            className="text-xs text-quantum-fgMuted hover:text-quantum-fgMuted transition-colors"
          >
            Cancelar importação
          </button>
        )}
      </div>
    </motion.div>
  );
}
