import { useState, type FormEvent } from 'react';
import { modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { fieldClass, labelClass } from '../bills/BillForm';
import { referenceDate } from '../transactions/ReconcileAccountDialog';
import { saoPauloDate } from '../../shared/lib/reconciliationMonth';
import { formatRate, measureStretch, type Series } from './performance';

export const dateBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
export const signedBRL = (cents: number) => `${cents > 0 ? '+' : cents < 0 ? '−' : ''}${formatBRL(Math.abs(cents) as Centavos)}`;

/** Valor digitado → centavos; null quando não é dinheiro. Zero vale: investimento todo resgatado. */
function parseCents(value: string): Centavos | null {
  try {
    const cents = toCentavos(value);
    return cents >= 0 ? cents : null;
  } catch {
    return null;
  }
}

/** Envio comum: trava o botão e mostra o erro sem fechar a janela. */
function useSubmit() {
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const submit = async (event: FormEvent, action: () => Promise<void> | string) => {
    event.preventDefault();
    if (saving) return;
    setError('');
    const result = action();
    if (typeof result === 'string') { setError(result); return; }
    setSaving(true);
    try {
      await result;
    } catch (err) {
      setError(err instanceof Error && err.message ? err.message : 'Não foi possível salvar. Tente de novo.');
      setSaving(false);
    }
  };
  return { error, saving, submit };
}

function Footer({ error, saving, label }: { error: string; saving: boolean; label: string }) {
  return (
    <>
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}
      <button type="submit" disabled={saving} className={`${modulePrimaryButton} w-full`}>{saving ? 'Salvando...' : label}</button>
    </>
  );
}

const NOT_MONEY = 'Digite um valor em reais, como 1.234,56.';

export interface NewInvestment { name: string; cents: Centavos; date: string }

export function NewInvestmentForm({ initial, onSave }: {
  initial?: NewInvestment | undefined; onSave: (input: NewInvestment) => Promise<void>;
}) {
  const today = todayLocalISO();
  const [name, setName] = useState(initial?.name ?? '');
  const [value, setValue] = useState(initial ? formatBRL(initial.cents).replace(/[^\d.,]/g, '') : '');
  const [date, setDate] = useState(initial?.date ?? today);
  const { error, saving, submit } = useSubmit();
  return (
    <form className="space-y-4" noValidate onSubmit={e => { void submit(e, () => {
      const cents = parseCents(value);
      if (!name.trim()) return 'Escreva o nome do investimento.';
      if (cents === null) return NOT_MONEY;
      if (!date || date > today) return 'A data não pode ser no futuro.';
      return onSave({ name: name.trim(), cents, date });
    }); }}>
      <label className={labelClass}>Nome do investimento
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Ex.: Tesouro Selic, CDB" className={fieldClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Valor na data (R$)
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${fieldClass} tabular-nums`} />
        </label>
        <label className={labelClass}>Data
          <input type="date" value={date} max={today} onChange={e => setDate(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <p className="text-sm text-quantum-fgMuted">Use o dia em que aplicou e o valor aplicado, ou o saldo de qualquer dia que você saiba. A rentabilidade conta a partir daí.</p>
      <Footer error={error} saving={saving} label="Salvar investimento" />
    </form>
  );
}

export function InformValueForm({ account, series, onSave }: {
  account: Account; series: Series; onSave: (month: string, cents: Centavos) => Promise<void>;
}) {
  const today = saoPauloDate.format(new Date());
  const [month, setMonth] = useState(today.slice(0, 7));
  const [value, setValue] = useState('');
  const { error, saving, submit } = useSubmit();
  const date = referenceDate(month, today);
  const cents = parseCents(value);
  const previous = date ? series.points.filter(p => p.date < date).pop() : undefined;
  const preview = previous && date && cents !== null ? measureStretch(previous, { date, cents }, series.flows) : null;
  return (
    <form className="space-y-4" noValidate onSubmit={e => { void submit(e, () => {
      if (!date) return 'Escolha um mês até o atual.';
      if (!previous) return `Escolha uma data depois de ${dateBR(account.openingDate ?? today)}, o começo deste investimento.`;
      if (cents === null) return NOT_MONEY;
      return onSave(month, cents);
    }); }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Mês
          <input type="month" value={month} max={today.slice(0, 7)} onChange={e => setMonth(e.target.value)} className={fieldClass} />
        </label>
        <label className={labelClass}>Saldo (R$)
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${fieldClass} tabular-nums`} />
        </label>
      </div>
      {date && <p className="text-sm text-quantum-fgMuted">Use o saldo que o banco ou a corretora mostra em {dateBR(date)}. Informar o mesmo mês de novo substitui o anterior.</p>}
      {preview && (
        <div role="status" className="rounded-xl border border-quantum-border bg-quantum-bgSecondary p-3 text-sm text-quantum-fg">
          <p>Resultado desde {dateBR(preview.from)}: <strong className="tabular-nums">{signedBRL(preview.gainCents)}</strong>{preview.rate !== null && ` (${formatRate(preview.rate)})`}</p>
          <p className="mt-1 text-quantum-fgMuted">
            {preview.netFlowCents === 0 ? 'Nenhum aporte ou resgate registrado nesse tempo.' : `Aportes menos resgates nesse tempo: ${signedBRL(preview.netFlowCents)}.`}
            {' '}Se faltar algum, registre antes: sem ele, o aporte parece rendimento.
          </p>
        </div>
      )}
      <Footer error={error} saving={saving} label="Salvar saldo" />
    </form>
  );
}

export type FlowKind = 'aporte' | 'resgate';

export function FlowForm({ account, onSave }: {
  account: Account; onSave: (kind: FlowKind, cents: Centavos, date: string) => Promise<void>;
}) {
  const today = todayLocalISO();
  const [kind, setKind] = useState<FlowKind>('aporte');
  const [value, setValue] = useState('');
  const [date, setDate] = useState(today);
  const { error, saving, submit } = useSubmit();
  return (
    <form className="space-y-4" noValidate onSubmit={e => { void submit(e, () => {
      const cents = parseCents(value);
      if (!cents) return 'Digite um valor maior que zero, como 500,00.';
      if (!date || date > today) return 'A data não pode ser no futuro.';
      if (account.openingDate && date <= account.openingDate) return `Escolha uma data depois de ${dateBR(account.openingDate)}, o começo deste investimento.`;
      return onSave(kind, cents, date);
    }); }}>
      <fieldset className="grid grid-cols-2 gap-1.5 rounded-xl border border-quantum-border p-1.5">
        <legend className="sr-only">O que aconteceu</legend>
        {([['aporte', 'Apliquei mais'], ['resgate', 'Resgatei']] as const).map(([id, label]) => (
          <label key={id} className={`flex min-h-11 cursor-pointer items-center justify-center rounded-lg px-2 text-sm font-semibold has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-quantum-accent ${kind === id ? 'bg-quantum-accentDim text-quantum-accent' : 'text-quantum-fgMuted hover:text-quantum-fg'}`}>
            <input type="radio" name="movimento" checked={kind === id} onChange={() => setKind(id)} className="sr-only" />{label}
          </label>
        ))}
      </fieldset>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Valor (R$)
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${fieldClass} tabular-nums`} />
        </label>
        <label className={labelClass}>Data
          <input type="date" value={date} max={today} onChange={e => setDate(e.target.value)} className={fieldClass} />
        </label>
      </div>
      <p className="text-sm text-quantum-fgMuted">Só o lado do investimento é lançado aqui. A saída ou entrada na conta corrente vem do extrato importado. Se você não importa extrato, use Transferir.</p>
      <Footer error={error} saving={saving} label="Registrar" />
    </form>
  );
}
