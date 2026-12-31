import { useEffect, useState, type FormEvent } from 'react';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, type Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { FinalInstallmentError, shortDate, type Bill } from './bills';
import { fieldClass, labelClass, parseAmount } from './BillForm';
import { findPaymentCandidates, type PayInput, type PaymentCandidate } from './useBills';

interface Props {
  bill: Bill;
  accounts: Account[];
  onPay: (input: PayInput) => Promise<void>;
}

const plain = (cents: Centavos) => formatBRL(cents).replace(/[^\d.,]/g, '');

export function PayBillForm({ bill, accounts, onPay }: Props) {
  const today = todayLocalISO();
  const [value, setValue] = useState(plain(bill.amountCents));
  const [paidOn, setPaidOn] = useState(today);
  const [accountId, setAccountId] = useState(
    accounts.some(a => a.id === bill.accountId) ? bill.accountId ?? '' : accounts.length === 1 ? accounts[0]!.id : '');
  const [found, setFound] = useState<{ cents: Centavos; items: PaymentCandidate[]; failed: boolean } | null>(null);
  const [choice, setChoice] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const cents = parseAmount(value);

  // O pagamento pode já ter vindo do extrato: procurar antes evita gasto em dobro.
  useEffect(() => {
    if (cents === null) return;
    let active = true;
    const timer = setTimeout(() => {
      (bill.kind === 'divida' ? findPaymentCandidates(cents, bill.dueDate, bill.refId) : findPaymentCandidates(cents, bill.dueDate)).then(
        items => { if (active) setFound({ cents, items, failed: false }); },
        () => { if (active) setFound({ cents, items: [], failed: true }); },
      );
    }, 250);
    return () => { active = false; clearTimeout(timer); };
  }, [cents, bill.dueDate, bill.kind, bill.refId]);

  const search = found && found.cents === cents ? found : null;
  const candidates = search?.items ?? [];
  const linked = candidates.find(c => c.id === choice);
  const mustChoose = candidates.length > 0 && choice === '';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (cents === null) { setError('Digite um valor maior que zero, como 120,50.'); return; }
    if (mustChoose) { setError('Diga se o pagamento já está nos lançamentos.'); return; }
    if (!linked && (!paidOn || paidOn > today)) { setError('A data do pagamento não pode ser no futuro.'); return; }
    setError('');
    setSaving(true);
    try {
      await onPay({ valueCents: linked ? linked.valueCents : cents, paidOn: linked ? linked.date : paidOn, accountId: accountId || null, transactionId: linked?.id });
    } catch (err) {
      setError(err instanceof FinalInstallmentError ? err.message : 'Não foi possível registrar o pagamento. Tente de novo.');
      setSaving(false);
    }
  };

  return (
    <form onSubmit={(e) => { void submit(e); }} className="space-y-4" noValidate>
      <p className="text-sm text-quantum-fgMuted [overflow-wrap:anywhere]">{bill.description}, vencimento {shortDate(bill.dueDate)}
        {bill.kind === 'divida' && '. O saldo em Dívidas é atualizado junto.'}
      </p>
      <label className={labelClass}>Valor pago (R$)
        <input value={value} onChange={e => { setValue(e.target.value); setChoice(''); }} inputMode="decimal" className={`${fieldClass} tabular-nums`} />
      </label>

      {candidates.length > 0 && (
        <fieldset className="space-y-2 rounded-xl border border-quantum-border p-3">
          <legend className="px-1 text-sm font-medium text-quantum-fg">Este pagamento já está nos lançamentos?</legend>
          {candidates.map(c => (
            <label key={c.id} className="flex min-h-11 items-center gap-3 text-sm text-quantum-fg">
              <input type="radio" name="pagamento" checked={choice === c.id} onChange={() => setChoice(c.id)} className="h-4 w-4 shrink-0" />
              <span className="min-w-0 [overflow-wrap:anywhere]">Sim: {c.description}, {shortDate(c.date)}{c.valueCents !== cents && `, ${formatBRL(c.valueCents)}`}</span>
            </label>
          ))}
          <label className="flex min-h-11 items-center gap-3 text-sm text-quantum-fg">
            <input type="radio" name="pagamento" checked={choice === 'novo'} onChange={() => setChoice('novo')} className="h-4 w-4 shrink-0" />
            Não, criar um lançamento novo
          </label>
        </fieldset>
      )}
      {search?.failed && (
        <p role="status" className="text-sm text-[var(--q-badge-warning-fg)]">
          Não deu para conferir se este pagamento já veio do extrato. Confira em Movimentações antes de confirmar.
        </p>
      )}

      {!linked && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={labelClass}>Data do pagamento
            <input type="date" value={paidOn} max={today} onChange={e => setPaidOn(e.target.value)} className={fieldClass} />
          </label>
          <label className={labelClass}>Saiu de
            <select value={accountId} onChange={e => setAccountId(e.target.value)} className={fieldClass}>
              <option value="">Não informar</option>
              {accounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            </select>
          </label>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}
      <button type="submit" disabled={saving || (cents !== null && !search)} className={`${modulePrimaryButton} w-full`}>
        {saving ? 'Registrando...' : cents !== null && !search ? 'Conferindo lançamentos...' : 'Confirmar pagamento'}
      </button>
    </form>
  );
}
