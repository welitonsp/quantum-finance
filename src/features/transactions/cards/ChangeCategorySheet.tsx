// Trocar a categoria de uma compra do cartão sem sair da aba Gastos (Itaú,
// Monarch, Copilot). Nada muda antes de a pessoa tocar em Salvar.
import { useState } from 'react';
import type { Transaction } from '../../../shared/types/transaction';
import { BottomSheet } from '../../../shared/components/ui/BottomSheet';
import { modulePrimaryButton } from '../../../shared/components/ui/ModuleLayout';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionAbsCentavos } from '../../../utils/transactionUtils';
import { isUsefulRuleKeyword } from '../ruleFromEdit';
import { spendIcon } from './spendStyles';

export interface CategoryChange {
  tx: Transaction;
  ids: string[];
  category: string;
  /** Guardar uma regra para as próximas importações desta loja. */
  always: boolean;
}

interface Props {
  tx: Transaction;
  storeName: string;
  /** Todas as compras da mesma loja no cartão, com esta. */
  sameStore: readonly Transaction[];
  categories: readonly string[];
  /** Rejeita quando não deu para gravar. */
  onSave: (change: CategoryChange) => Promise<void>;
  onClose: () => void;
}

export default function ChangeCategorySheet({ tx, storeName, sameStore, categories, onSave, onClose }: Props) {
  const current = tx.category ?? 'Diversos';
  const [category, setCategory] = useState(current);
  const [everything, setEverything] = useState(false);
  const [always, setAlways] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const others = sameStore.filter(t => t.id !== tx.id && (t.category ?? 'Diversos') !== category);
  const targets = [...(category !== current ? [tx] : []), ...(everything ? others : [])];
  const options = categories.includes(current) ? categories : [current, ...categories];

  const save = async () => {
    if (busy || targets.length === 0) return;
    setBusy(true);
    setError(false);
    try {
      await onSave({ tx, ids: targets.map(t => t.id), category, always });
      onClose();
    } catch {
      setError(true);
      setBusy(false);
    }
  };

  return (
    <BottomSheet open onClose={busy ? () => undefined : onClose} title="Trocar categoria">
      <p className="truncate text-sm font-medium text-quantum-fg">{tx.description}</p>
      <p className="text-xs text-quantum-fgMuted">
        {String(tx.date).slice(0, 10).split('-').reverse().join('/')} · {formatCurrency(fromCentavos(getTransactionAbsCentavos(tx)))}
      </p>
      <div role="radiogroup" aria-label="Categoria" className="mt-4 flex flex-wrap gap-2">
        {options.map(name => {
          const Icon = spendIcon(name);
          const on = name === category;
          return (
            <button
              key={name} type="button" role="radio" aria-checked={on} disabled={busy} onClick={() => setCategory(name)}
              className={`inline-flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors ${
                on ? 'border-quantum-accent bg-quantum-accentDim font-semibold text-quantum-fg' : 'border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
              }`}
            >
              <Icon aria-hidden="true" className="h-4 w-4 shrink-0" /> {name}
            </button>
          );
        })}
      </div>
      <div className="mt-4 space-y-1 text-sm text-quantum-fg">
        {others.length > 0 && (
          <label className="flex min-h-11 items-center gap-2.5">
            <input type="checkbox" checked={everything} disabled={busy} onChange={e => setEverything(e.target.checked)} className="h-5 w-5 shrink-0" />
            {others.length === 1 ? `Mudar também a outra compra em ${storeName}` : `Mudar também as outras ${others.length} compras em ${storeName}`}
          </label>
        )}
        {isUsefulRuleKeyword(tx.description) && (
          <label className="flex min-h-11 items-center gap-2.5">
            <input type="checkbox" checked={always} disabled={busy} onChange={e => setAlways(e.target.checked)} className="h-5 w-5 shrink-0" />
            Usar esta categoria nas próximas importações desta loja
          </label>
        )}
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-rose-400">Não foi possível salvar tudo. Confira a categoria da compra e tente de novo.</p>}
      <button type="button" disabled={busy || targets.length === 0} onClick={() => void save()} className={`${modulePrimaryButton} mt-3 min-h-11 w-full disabled:opacity-50`}>
        {busy ? 'Salvando…' : targets.length > 1 ? `Salvar em ${targets.length} compras` : 'Salvar'}
      </button>
    </BottomSheet>
  );
}
