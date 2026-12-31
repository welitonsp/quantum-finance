import { useEffect, useState, type FormEvent } from 'react';
import type { Debt } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import { DebtDialog, DebtField, DialogActions } from './DebtDialog';
import { debtInstallment } from '../../lib/debtMath';
import { StatementPicker, type StatementChoice } from '../statementMatch/StatementPicker';
import { searchStatement, shiftDays, type PaymentCandidate } from '../statementMatch/statementSearch';
import { SEARCH_DAYS, linkBlocker, linkEffect, pendingPayments, transactionPayment, waitsOlder } from './debtLinks';
import { debtRegisteredOn, suggestForDebt } from './debtPaymentMatch';
import { DebtPaymentError, paidOnLabel, type RegisterDebtPaymentInput } from './debtPayments';

/** O que a pessoa confirmou no modal. */
export interface DebtPaymentInput {
  amountCents: Centavos;
  countsInstallment: boolean;
  paidOn: string;
  /** Preenchidos quando o pagamento foi escolhido no extrato. */
  source?: RegisterDebtPaymentInput['source'];
  transactionId?: string | null;
  note?: string;
}

/** Confere o que foi digitado contra o saldo da dívida. Texto = erro para mostrar. */
export function parseDebtPayment(debt: Pick<Debt, 'remainingCents' | 'installments' | 'paidInstallments' | 'fixedPaymentCents'>,
  amount: string, paidOn: string, countsInstallment: boolean): DebtPaymentInput | string {
  let amountCents: Centavos;
  try {
    amountCents = toCentavos(amount);
  } catch {
    return 'Valor inválido';
  }
  const balance = formatBRL(debt.remainingCents);
  if (amountCents <= 0) return 'Valor deve ser positivo';
  if (amountCents > debt.remainingCents) return `Valor maior que o saldo de ${balance}`;
  // Valor combinado: pagar menos na última só deixa o resto para o mês seguinte.
  const isLast = debt.paidInstallments + 1 >= debt.installments;
  if (countsInstallment && !debt.fixedPaymentCents && isLast && amountCents < debt.remainingCents) {
    return `A última parcela precisa quitar o saldo de ${balance}. Para um pagamento parcial, desmarque "Contar como parcela paga".`;
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) return 'Informe a data do pagamento';
  return { amountCents, countsInstallment, paidOn };
}

/**
 * Registra um pagamento: escolhido no extrato (fica ligado ao lançamento e não
 * abate duas vezes) ou, se não está lá, digitado. `installment` é o «Paguei a
 * parcela»: sem lançamento, vale a parcela do mês.
 */
export default function DebtPaymentModal({ debt, installment = false, onClose, onConfirm }: {
  debt: Debt;
  installment?: boolean;
  onClose: () => void;
  onConfirm: (debt: Debt, payment: DebtPaymentInput) => Promise<void>;
}) {
  const today = todayLocalISO();
  const since = debtRegisteredOn(debt);
  const from = since > shiftDays(today, -SEARCH_DAYS) ? since : shiftDays(today, -SEARCH_DAYS);
  const [rows, setRows] = useState<PaymentCandidate[] | 'failed' | null>(null);
  const [choice, setChoice] = useState<StatementChoice>(null);
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(today);
  const [countsInstallment, setCountsInstallment] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  // O pagamento pode já ter vindo do extrato: procurar antes evita abater duas vezes.
  useEffect(() => {
    let active = true;
    searchStatement({ from, until: today }).then(
      items => { if (active) setRows(items); },
      () => { if (active) setRows('failed'); },
    );
    return () => { active = false; };
  }, [from, today]);

  const suggestions = Array.isArray(rows) ? suggestForDebt(rows, debt) : [];
  const picked = choice !== null && choice !== 'nenhum' ? choice : null;
  const blocker = picked && linkBlocker(debt, picked);
  const mustChoose = choice === null && suggestions.length > 0;
  const manual = !picked && !mustChoose;
  const { principalCents, totalCents } = debtInstallment(debt);
  const label = installment ? 'Paguei a parcela' : 'Abater pagamento';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (mustChoose) { setError('Escolha o lançamento do extrato ou diga que ele não está lá.'); return; }
    const payment = picked ? blocker ?? transactionPayment(debt, picked)
      : installment ? (/^\d{4}-\d{2}-\d{2}$/.test(paidOn) ? { amountCents: principalCents, countsInstallment: true, paidOn } : 'Informe a data do pagamento')
      : parseDebtPayment(debt, amount, paidOn, countsInstallment);
    if (typeof payment === 'string') { setError(payment); return; }
    setError('');
    setSaving(true);
    try {
      const wait = picked && waitsOlder(await pendingPayments(debt.uid, debt, picked.date), picked);
      if (wait) { setError(wait); return; }
      await onConfirm(debt, payment);
      onClose();
    } catch (err) {
      setError(err instanceof DebtPaymentError ? err.message : 'Não foi possível abater o pagamento. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DebtDialog label={label} size="medium" busy={saving} onClose={onClose}>
      <div>
        <h2 className="text-lg font-semibold">{label}</h2>
        <p className="text-xs text-quantum-fgMuted">{debt.name} · saldo {formatBRL(debt.remainingCents)}</p>
      </div>
      <form onSubmit={e => { void handleSubmit(e); }} noValidate className="space-y-4">
        <StatementPicker suggestions={suggestions} loading={rows === null} choice={choice} onChoose={next => { setChoice(next); setError(''); }}
          from={from} until={today} noneLabel="Não está no extrato: registrar à mão" />
        {from === since && <p className="text-xs text-quantum-fgMuted">Pagamentos de antes de {paidOnLabel(since)}, quando a dívida foi cadastrada, já estão fora do saldo.</p>}
        {rows === 'failed' && (
          <p role="status" className="text-sm text-[var(--q-badge-warning-fg)]">Não deu para conferir o extrato. Veja em Movimentações se este pagamento já está lá.</p>
        )}
        {picked && !blocker && <p role="status" className="text-sm text-quantum-fg">{linkEffect(debt, picked.valueCents)}</p>}
        {picked && blocker && <p role="status" className="text-sm text-[var(--q-badge-warning-fg)]">{blocker}</p>}
        {manual && (<>
          {installment
            ? <p className="text-sm text-quantum-fg">Parcela {debt.paidInstallments + 1} de {debt.installments}, {formatBRL(totalCents)}.</p>
            : <DebtField id="debt-payment-amount" label="Valor pago (R$)" inputMode="decimal" placeholder="0,00" value={amount}
                onChange={e => { setAmount(e.target.value); setChoice('nenhum'); }} />}
          <DebtField id="debt-payment-date" label="Data do pagamento" type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} />
          {!installment && debt.paidInstallments < debt.installments && (
            <label className="flex min-h-11 items-center gap-2 text-sm text-quantum-fg">
              <input type="checkbox" checked={countsInstallment} onChange={e => setCountsInstallment(e.target.checked)} />
              Contar como parcela paga ({debt.paidInstallments + 1} de {debt.installments})
            </label>
          )}
        </>)}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <DialogActions onCancel={onClose} submitLabel={installment ? 'Registrar parcela' : 'Abater'} saving={saving} disabled={!!blocker || (installment && rows === null && !picked)} />
      </form>
    </DebtDialog>
  );
}
