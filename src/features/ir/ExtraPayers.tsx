import { useEffect, useRef } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { payerLabel, type PayerTotals } from './tax/payers';

export interface ExtraPayer {
  id: number;
  name: string;
  taxable: string;
  withholding: string;
  official: string;
  decimo: string;
  decimoWithholding: string;
}

export type PayerMoneyField = Exclude<keyof ExtraPayer, 'id' | 'name'>;

export const PAYER_LABELS: Record<PayerMoneyField, string> = {
  taxable: 'Rendimentos tributáveis (sem o 13º)',
  withholding: 'Imposto retido (sem o do 13º)',
  official: 'Previdência oficial',
  decimo: '13º salário',
  decimoWithholding: 'Imposto retido sobre o 13º',
};

/** Fonte em branco com um id ainda não usado na lista. */
export function newPayer(payers: readonly ExtraPayer[]): ExtraPayer {
  return { id: Math.max(0, ...payers.map(p => p.id)) + 1, name: '', taxable: '', withholding: '', official: '', decimo: '', decimoWithholding: '' };
}

const PAYER_FIELDS = Object.keys(PAYER_LABELS) as PayerMoneyField[];
const MAX_EXTRA = 19;

export const canAddPayer = (count: number) => count < MAX_EXTRA;

/** Segunda fonte pagadora em diante. A primeira são os campos do passo 1. */
export default function ExtraPayers({ payers, onChange, totals, inputClass }: {
  payers: readonly ExtraPayer[];
  onChange: (next: ExtraPayer[]) => void;
  totals: PayerTotals | null;
  inputClass: string;
}) {
  const addButton = useRef<HTMLButtonElement>(null);
  const newName = useRef<HTMLInputElement>(null);
  const focusNew = useRef(false);
  useEffect(() => {
    if (!focusNew.current) return;
    focusNew.current = false;
    newName.current?.focus();
  }, [payers.length]);

  function add() {
    focusNew.current = true;
    onChange([...payers, newPayer(payers)]);
  }
  function remove(id: number) {
    onChange(payers.filter(p => p.id !== id));
    addButton.current?.focus();
  }

  return (
    <div className="space-y-3">
      {payers.map((payer, i) => {
        const label = payerLabel(i + 1, '');
        return (
          <fieldset key={payer.id} className="rounded-lg border border-quantum-border p-3">
            <legend className="px-1 text-sm font-medium text-quantum-fg">{label}</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-sm text-quantum-fgMuted">
                Nome da fonte (opcional)
                <input
                  ref={i === payers.length - 1 ? newName : undefined} autoComplete="off" maxLength={60} className={inputClass}
                  value={payer.name} onChange={e => onChange(payers.map(p => p.id === payer.id ? { ...p, name: e.target.value } : p))}
                />
              </label>
              {PAYER_FIELDS.map(field => (
                <label key={field} className="block text-sm text-quantum-fgMuted">
                  {PAYER_LABELS[field]}
                  <input
                    inputMode="decimal" autoComplete="off" placeholder="0,00" className={inputClass}
                    value={payer[field]} onChange={e => onChange(payers.map(p => p.id === payer.id ? { ...p, [field]: e.target.value } : p))}
                  />
                </label>
              ))}
            </div>
            <button type="button" onClick={() => remove(payer.id)} className="mt-2 flex min-h-11 items-center gap-2 text-sm font-medium text-[var(--q-badge-danger-fg)]">
              <Trash2 className="h-4 w-4" aria-hidden="true" /> Remover {label}
            </button>
          </fieldset>
        );
      })}

      {canAddPayer(payers.length) && (
        <button ref={addButton} type="button" onClick={add} className="flex min-h-11 items-center gap-2 text-sm font-medium text-quantum-accent">
          <Plus className="h-4 w-4" aria-hidden="true" /> Adicionar outra fonte pagadora
        </button>
      )}

      {payers.length > 0 && totals && (
        <p className="text-sm text-quantum-fg">
          Soma das {payers.length + 1} fontes: tributáveis <strong>{formatBRL(totals.taxableCents)}</strong>, imposto retido <strong>{formatBRL(totals.withholdingCents)}</strong>.
          <span className="mt-1 block text-quantum-fgMuted">
            Cada fonte calcula a retenção sem saber das outras. Por isso é comum faltar imposto no ajuste anual.
          </span>
        </p>
      )}
    </div>
  );
}
