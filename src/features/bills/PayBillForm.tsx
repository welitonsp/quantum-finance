import { useEffect, useState, type FormEvent } from 'react';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, type Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { modulePrimaryButton } from '../../shared/components/ui/ModuleLayout';
import { FinalInstallmentError, shortDate, type Bill } from './bills';
import { fieldClass, labelClass, parseAmount } from './BillForm';
import { installmentTolerance } from '../../lib/debtMath';
import { StatementPicker, type StatementChoice } from '../statementMatch/StatementPicker';
import { shiftDays, type PaymentCandidate } from '../statementMatch/statementSearch';
import { findPaymentCandidates, type PayInput } from './useBills';

/** Quanto antes do vencimento a busca no extrato alcança. */
const SEARCH_DAYS = 90;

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
  const [choice, setChoice] = useState<StatementChoice>(null);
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
  const linked = choice !== null && choice !== 'nenhum' ? choice : undefined;
  const mustChoose = candidates.length > 0 && choice === null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const paidCents = linked ? linked.valueCents : cents;
    if (paidCents === null) { setError('Digite um valor maior que zero, como 120,50.'); return; }
    if (mustChoose) { setError('Escolha o lançamento do extrato ou diga que ele não está lá.'); return; }
    if (!linked && (!paidOn || paidOn > today)) { setError('A data do pagamento não pode ser no futuro.'); return; }
    setError('');
    setSaving(true);
    try {
      await onPay({ valueCents: paidCents, paidOn: linked ? linked.date : paidOn, accountId: accountId || null, transactionId: linked?.id });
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
        <input value={value} onChange={e => { setValue(e.target.value); setChoice(null); }} inputMode="decimal" className={`${fieldClass} tabular-nums`} />
      </label>

      <StatementPicker suggestions={candidates} loading={cents !== null && !search} choice={choice} onChoose={setChoice}
        from={shiftDays(bill.dueDate < today ? bill.dueDate : today, -SEARCH_DAYS)} until={today}
        noneLabel="Não está no extrato: criar um lançamento novo" />
      {linked && linked.valueCents !== bill.amountCents && (
        <p role="status" className="text-sm text-quantum-fgMuted">
          Vale o valor do extrato, {formatBRL(linked.valueCents)}.
          {bill.kind === 'divida' && linked.valueCents < bill.amountCents - installmentTolerance(bill.amountCents)
            && ` É menos que a parcela de ${formatBRL(bill.amountCents)} e, mesmo assim, conta como a parcela do mês. Para um pagamento parcial, use Abater pagamento em Dívidas.`}
        </p>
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
