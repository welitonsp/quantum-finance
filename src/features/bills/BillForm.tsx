import { useId, useState, type FormEvent } from 'react';
import toast from 'react-hot-toast';
import { todayLocalISO } from '../../shared/lib/txDate';
import { fromCentavos, toCentavos, type Centavos } from '../../shared/types/money';
import type { Account, RecurringTask } from '../../shared/types/transaction';
import { modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';

interface Props {
  categories: string[];
  accounts: Account[];
  onSave: (task: Omit<RecurringTask, 'id'>) => Promise<unknown>;
  onDone: () => void;
}

export const fieldClass =
  'mt-1 w-full min-w-0 min-h-11 rounded-xl border border-quantum-border bg-quantum-bg px-3 py-2.5 text-base sm:text-sm text-quantum-fg focus:outline-none focus-visible:border-quantum-accent';
export const labelClass = 'block min-w-0 text-sm font-medium text-quantum-fg';

/** Valor digitado → centavos positivos; null quando não é dinheiro. */
export function parseAmount(value: string): Centavos | null {
  try {
    const cents = toCentavos(value);
    return cents > 0 ? cents : null;
  } catch {
    return null;
  }
}

export function BillForm({ categories, accounts, onSave, onDone }: Props) {
  const id = useId();
  const [description, setDescription] = useState('');
  const [value, setValue] = useState('');
  const [due, setDue] = useState(todayLocalISO());
  const [repeat, setRepeat] = useState<'unica' | 'mensal' | 'anual'>('unica');
  const [category, setCategory] = useState(categories.includes('Moradia') ? 'Moradia' : categories[0] ?? '');
  const [accountId, setAccountId] = useState('');
  const [auto, setAuto] = useState(false);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const chosenCategory = categories.includes(category) ? category : categories[0] ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseAmount(value);
    if (!description.trim()) { setError('Escreva o nome da conta.'); return; }
    if (cents === null) { setError('Digite um valor maior que zero, como 120,50.'); return; }
    if (!due) { setError('Escolha a data de vencimento.'); return; }
    if (!chosenCategory) { setError('Escolha uma categoria.'); return; }
    setError('');
    setSaving(true);
    try {
      await onSave({
        description: description.trim(),
        value: fromCentavos(cents),
        category: chosenCategory,
        type: 'saida',
        frequency: repeat === 'anual' ? 'anual' : 'mensal',
        dueDay: Number(due.slice(8)),
        ...(repeat === 'anual' ? { dueMonth: Number(due.slice(5, 7)) } : {}),
        startDate: due,
        // Uma vez = começa e termina no próprio vencimento.
        ...(repeat === 'unica' ? { endDate: due } : {}),
        accountId: accountId || null,
        cardId: null,
        autoPost: repeat !== 'unica' && auto,
        active: true,
      });
      toast.success('Conta salva.');
      onDone();
    } catch {
      setError('Não foi possível salvar a conta. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => { void submit(e); }} className="space-y-4" noValidate>
      <label className={labelClass}>Nome da conta
        <input value={description} onChange={e => setDescription(e.target.value)} maxLength={200} placeholder="Ex.: Condomínio, IPTU" className={fieldClass} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>Valor (R$)
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${fieldClass} tabular-nums`} />
        </label>
        <label className={labelClass}>Vencimento
          <input type="date" value={due} max="9999-12-31" onChange={e => setDue(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>Repete
          <select value={repeat} onChange={e => setRepeat(e.target.value as typeof repeat)} className={fieldClass}>
            <option value="unica">Não repete</option>
            <option value="mensal">Todo mês</option>
            <option value="anual">Todo ano</option>
          </select>
        </label>
        <label className={labelClass}>Categoria
          <select value={chosenCategory} onChange={e => setCategory(e.target.value)} className={fieldClass}>
            {categories.map(c => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
      </div>
      <label className={labelClass}>Conta de onde sai
        <select value={accountId} onChange={e => setAccountId(e.target.value)} className={fieldClass}>
          <option value="">Escolher na hora de pagar</option>
          {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
        </select>
      </label>
      {repeat !== 'unica' && (
        <label htmlFor={`${id}-auto`} className="flex min-h-11 items-start gap-3 text-sm text-quantum-fg">
          <input id={`${id}-auto`} type="checkbox" checked={auto} onChange={e => setAuto(e.target.checked)} className="mt-1 h-4 w-4" />
          <span>É débito automático
            <span className="block text-xs text-quantum-fgMuted">O app lança sozinho no vencimento, sem pedir confirmação.</span>
          </span>
        </label>
      )}
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}
      <button type="submit" disabled={saving} className={`${modulePrimaryButton} w-full`}>{saving ? 'Salvando...' : 'Salvar conta'}</button>
    </form>
  );
}
