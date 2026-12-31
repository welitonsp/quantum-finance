import { useId, useState, type FormEvent } from 'react';
import CategoryOptions from '../../shared/components/CategoryOptions';
import type { GroupedCategoryLike } from '../../shared/data/categoryCatalog';
import toast from 'react-hot-toast';
import { recurringCents } from '../../lib/recurringSummary';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, fromCentavos, toCentavos, type Centavos } from '../../shared/types/money';
import type { Account, BusinessDayRule, CreditCard, RecurringTask } from '../../shared/types/transaction';
import { modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';

interface Props {
  categories: string[];
  /** Categorias da pessoa, para separar as opções por grupo. */
  categoryGroups?: ReadonlyArray<GroupedCategoryLike>;
  accounts: Account[];
  cards: CreditCard[];
  /** Valores já preenchidos: a conta achada no extrato. */
  initial?: Omit<RecurringTask, 'id'>;
  onSave: (task: Omit<RecurringTask, 'id'>) => Promise<unknown>;
  onDone: () => void;
}

export const fieldClass =
  'mt-1 w-full min-w-0 min-h-11 rounded-xl border border-quantum-border bg-quantum-bg px-3 py-2.5 text-base sm:text-sm text-quantum-fg focus:outline-none focus-visible:border-quantum-accent';
export const labelClass = 'block min-w-0 text-sm font-medium text-quantum-fg';

export const plainAmount = (cents: Centavos) => formatBRL(cents).replace(/[^\d.,]/g, '');

/** Valor digitado → centavos positivos; null quando não é dinheiro. */
export function parseAmount(value: string): Centavos | null {
  try {
    const cents = toCentavos(value);
    return cents > 0 ? cents : null;
  } catch {
    return null;
  }
}

type Method = 'eu' | 'debito' | 'cartao';
type Repeat = 'unica' | 'mensal' | 'anual';

const METHOD_HINT: Record<Method, string> = {
  eu: 'Você toca em Paguei quando pagar. Se passar do dia, o app avisa.',
  debito: 'O app lança sozinho no vencimento, sem pedir confirmação.',
  cartao: 'O app lança sozinho na fatura do cartão escolhido.',
};

export function BillForm({ categories, categoryGroups, accounts, cards, initial, onSave, onDone }: Props) {
  const id = useId();
  const [description, setDescription] = useState(initial?.description ?? '');
  const [value, setValue] = useState(initial ? plainAmount(recurringCents(initial)) : '');
  const [due, setDue] = useState(initial?.startDate ?? todayLocalISO());
  const [repeat, setRepeat] = useState<Repeat>('mensal');
  const [category, setCategory] = useState(initial?.category ?? (categories.includes('Moradia') ? 'Moradia' : categories[0] ?? ''));
  const [accountId, setAccountId] = useState(accounts.some(a => a.id === initial?.accountId) ? initial?.accountId ?? '' : '');
  const [method, setMethod] = useState<Method>('eu');
  const [cardId, setCardId] = useState(cards[0]?.id ?? '');
  const [until, setUntil] = useState('');
  const [dayRule, setDayRule] = useState<BusinessDayRule>('nenhum');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const card = cards.find(c => c.id === cardId);
  const chosenCategory = categories.includes(category) ? category : categories[0] ?? '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const cents = parseAmount(value);
    if (!description.trim()) { setError('Escreva o nome da conta.'); return; }
    if (cents === null) { setError('Digite um valor maior que zero, como 120,50.'); return; }
    if (!due) { setError('Escolha a data de vencimento.'); return; }
    if (repeat !== 'unica' && until && until < due) { setError('A última cobrança não pode ser antes do primeiro vencimento.'); return; }
    if (method === 'cartao' && !card) { setError('Escolha o cartão.'); return; }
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
        // Dia 31 sugerido num mês curto aparece como 28: sem trocar a data, vale o dia do mês todo.
        dueDay: initial?.dueDay && due === initial.startDate ? initial.dueDay : Number(due.slice(8)),
        ...(repeat === 'anual' ? { dueMonth: Number(due.slice(5, 7)) } : {}),
        startDate: due,
        // Uma vez = começa e termina no próprio vencimento.
        ...(repeat === 'unica' ? { endDate: due } : until ? { endDate: until } : {}),
        accountId: method === 'cartao' ? null : accountId || null,
        cardId: method === 'cartao' ? card?.id ?? null : null,
        businessDayRule: repeat === 'unica' ? 'nenhum' : dayRule,
        autoPost: method !== 'eu',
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
        <label className={labelClass}>{repeat === 'unica' ? 'Vencimento' : 'Primeiro vencimento'}
          <input type="date" value={due} max="9999-12-31" onChange={e => setDue(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-quantum-fg">Como é paga</legend>
        <div className={`grid ${cards.length > 0 ? 'grid-cols-3' : 'grid-cols-2'} gap-1.5 rounded-xl border border-quantum-border p-1.5`}>
          {([['eu', 'Eu pago'], ['debito', 'Débito automático'], ...(cards.length > 0 ? [['cartao', 'Cartão']] : [])] as Array<[Method, string]>).map(([value_, label]) => (
            <label key={value_} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2 text-center text-sm font-semibold leading-tight has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-quantum-accent ${method === value_ ? 'bg-quantum-accentDim text-quantum-accent' : 'text-quantum-fgMuted hover:text-quantum-fg'}`}>
              <input type="radio" name={`${id}-metodo`} checked={method === value_} className="sr-only"
                onChange={() => { setMethod(value_); if (value_ !== 'eu' && repeat === 'unica') setRepeat('mensal'); }} />
              {label}
            </label>
          ))}
        </div>
        <p className="text-xs text-quantum-fgMuted" aria-live="polite">{METHOD_HINT[method]}</p>
      </fieldset>
      {method === 'cartao' ? (
        <label className={labelClass}>Cartão
          <select value={cardId} onChange={e => setCardId(e.target.value)} className={fieldClass}>
            {cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      ) : (
        <label className={labelClass}>Conta de onde sai
          <select value={accountId} onChange={e => setAccountId(e.target.value)} className={fieldClass}>
            <option value="">{method === 'eu' ? 'Escolher na hora de pagar' : 'Não informar'}</option>
            {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
          </select>
        </label>
      )}
      <div className="grid grid-cols-2 gap-3">
        <label className={labelClass}>Repete
          <select value={repeat} onChange={e => setRepeat(e.target.value as Repeat)} className={fieldClass}>
            <option value="mensal">Todo mês</option>
            <option value="anual">Todo ano</option>
            {method === 'eu' && <option value="unica">Não repete</option>}
          </select>
        </label>
        <label className={labelClass}>Categoria
          <select value={chosenCategory} onChange={e => setCategory(e.target.value)} className={fieldClass}>
            <CategoryOptions names={categories} categories={categoryGroups} />
          </select>
        </label>
      </div>
      {repeat !== 'unica' && (
        <details className="rounded-xl border border-quantum-border px-3">
          <summary className="min-h-11 cursor-pointer py-3 text-sm font-medium text-quantum-fg">Mais opções</summary>
          <div className="space-y-4 pb-3">
            <label className={labelClass}>Última cobrança (deixe em branco se não acaba)
              <input type="date" value={until} min={due} max="9999-12-31" onChange={e => setUntil(e.target.value)} className={fieldClass} />
            </label>
            <label className={labelClass}>Se cair em fim de semana ou feriado
              <select value={dayRule} onChange={e => setDayRule(e.target.value as BusinessDayRule)} className={fieldClass}>
                <option value="nenhum">Manter a data</option>
                <option value="postergar">Próximo dia útil</option>
                <option value="antecipar">Dia útil anterior</option>
              </select>
            </label>
          </div>
        </details>
      )}
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}
      <button type="submit" disabled={saving} className={`${modulePrimaryButton} w-full`}>{saving ? 'Salvando...' : 'Salvar conta'}</button>
    </form>
  );
}
