import { useId, useMemo, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import type { SplitPart } from '../../shared/services/supabase/transactionRepoSupabase';
import { formatBRL } from '../../shared/types/money';
import { MAX_SPLIT_PARTS, planSplit, type SplitDraftPart } from './splitPlan';

interface Props {
  transaction: Transaction;
  /** Nomes das categorias que servem para o tipo do lançamento. */
  categoryNames: readonly string[];
  onConfirm: (parts: SplitPart[]) => Promise<void>;
  onClose: () => void;
}

/** Tela para dividir um lançamento entre categorias; a 1ª parte fica com o que sobra. */
export function SplitTransactionDialog({ transaction, categoryNames, onConfirm, onClose }: Props) {
  const titleId = useId();
  const total = transaction.value_cents ?? 0;
  const options = useMemo(() => {
    const names = [...categoryNames];
    if (transaction.category && !names.includes(transaction.category)) names.unshift(transaction.category);
    return names;
  }, [categoryNames, transaction.category]);

  const [draft, setDraft] = useState<SplitDraftPart[]>([
    { category: transaction.category ?? '', amount: '' },
    { category: '', amount: '' },
  ]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [touched, setTouched] = useState(false);

  const plan = planSplit(total, draft);

  const update = (index: number, patch: Partial<SplitDraftPart>) => {
    setDraft(prev => prev.map((part, i) => (i === index ? { ...part, ...patch } : part)));
    setError('');
  };

  const submit = async () => {
    setTouched(true);
    if (!plan.ok) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm(plan.parts);
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Não foi possível dividir o lançamento.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4" role="presentation">
      <div role="dialog" aria-modal="true" aria-labelledby={titleId}
        className="w-full max-w-md max-h-[calc(100dvh-2rem)] overflow-y-auto overscroll-contain rounded-2xl border border-quantum-border bg-quantum-card p-5 shadow-2xl space-y-4">
        <div>
          <h2 id={titleId} className="text-base font-bold text-quantum-fg">Dividir entre categorias</h2>
          <p className="mt-1 text-sm text-quantum-fgMuted">
            “{transaction.description}” tem {formatBRL(total)}. Digite quanto vai para cada categoria;
            o que sobrar fica na primeira.
          </p>
        </div>

        <ul className="space-y-2">
          {draft.map((part, index) => (
            <li key={index} className="flex items-center gap-2">
              <select
                aria-label={`Categoria da parte ${index + 1}`}
                value={part.category}
                onChange={e => update(index, { category: e.target.value })}
                className="min-w-0 flex-1 rounded-lg border border-quantum-border bg-quantum-bgSecondary px-2 py-2 text-sm text-quantum-fg"
              >
                <option value="">Escolha…</option>
                {options.map(name => <option key={name} value={name}>{name}</option>)}
              </select>
              {index === 0 ? (
                <span aria-label="Valor da parte 1" className="w-28 text-right text-sm font-semibold text-quantum-fg">
                  {plan.remainderCents !== null && plan.remainderCents > 0 ? formatBRL(plan.remainderCents) : '—'}
                </span>
              ) : (
                <input
                  aria-label={`Valor da parte ${index + 1}`}
                  inputMode="decimal"
                  placeholder="0,00"
                  value={part.amount}
                  onChange={e => update(index, { amount: e.target.value })}
                  className="w-28 rounded-lg border border-quantum-border bg-quantum-bgSecondary px-2 py-2 text-right text-sm text-quantum-fg"
                />
              )}
              {index > 0 && draft.length > 2 ? (
                <button type="button" aria-label={`Tirar a parte ${index + 1}`}
                  onClick={() => setDraft(prev => prev.filter((_, i) => i !== index))}
                  className="rounded-lg p-2 text-quantum-fgMuted hover:text-red-300">
                  <Trash2 className="h-4 w-4" />
                </button>
              ) : <span className="w-8" />}
            </li>
          ))}
        </ul>

        {draft.length < MAX_SPLIT_PARTS && (
          <button type="button" onClick={() => setDraft(prev => [...prev, { category: '', amount: '' }])}
            className="flex items-center gap-1 text-xs font-semibold text-quantum-accent hover:underline">
            <Plus className="h-3.5 w-3.5" /> Adicionar parte
          </button>
        )}

        {(error || (touched && !plan.ok)) && (
          <p role="alert" className="text-sm text-red-300">{error || (!plan.ok ? plan.message : '')}</p>
        )}

        <div className="flex gap-3">
          <button type="button" onClick={onClose} disabled={busy} className="btn-quantum-secondary flex-1 py-2.5 text-sm">
            Cancelar
          </button>
          <button type="button" onClick={() => void submit()} disabled={busy} className="btn-quantum-primary flex-[2] py-2.5 text-sm font-semibold">
            {busy ? 'Dividindo...' : 'Dividir'}
          </button>
        </div>
      </div>
    </div>
  );
}
