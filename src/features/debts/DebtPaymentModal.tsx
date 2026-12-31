import { useState, type FormEvent } from 'react';
import type { Debt } from '../../hooks/useDebts';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import { DebtDialog, DebtField, DialogActions } from './DebtDialog';
import { DebtPaymentError } from './debtPayments';

/** O que a pessoa confirmou no modal. */
export interface DebtPaymentInput {
  amountCents: Centavos;
  countsInstallment: boolean;
  paidOn: string;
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

/** Abate um pagamento digitado à mão. */
export default function DebtPaymentModal({ debt, onClose, onConfirm }: {
  debt: Debt;
  onClose: () => void;
  onConfirm: (debt: Debt, payment: DebtPaymentInput) => Promise<void>;
}) {
  const [amount, setAmount] = useState('');
  const [paidOn, setPaidOn] = useState(() => todayLocalISO());
  const [countsInstallment, setCountsInstallment] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const payment = parseDebtPayment(debt, amount, paidOn, countsInstallment);
    if (typeof payment === 'string') { setError(payment); return; }
    setError('');
    setSaving(true);
    try {
      await onConfirm(debt, payment);
      onClose();
    } catch (err) {
      setError(err instanceof DebtPaymentError ? err.message : 'Não foi possível abater o pagamento. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <DebtDialog label="Abater pagamento" busy={saving} onClose={onClose}>
      <div>
        <h2 className="text-lg font-semibold">Abater pagamento</h2>
        <p className="text-xs text-quantum-fgMuted">{debt.name} · saldo {formatBRL(debt.remainingCents)}</p>
      </div>
      <form onSubmit={e => { void handleSubmit(e); }} noValidate className="space-y-4">
        <DebtField id="debt-payment-amount" label="Valor pago (R$)" inputMode="decimal" placeholder="0,00" value={amount} onChange={e => setAmount(e.target.value)} />
        <DebtField id="debt-payment-date" label="Data do pagamento" type="date" value={paidOn} onChange={e => setPaidOn(e.target.value)} />
        {debt.paidInstallments < debt.installments && (
          <label className="flex min-h-11 items-center gap-2 text-sm text-quantum-fg">
            <input type="checkbox" checked={countsInstallment} onChange={e => setCountsInstallment(e.target.checked)} />
            Contar como parcela paga ({debt.paidInstallments + 1} de {debt.installments})
          </label>
        )}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <DialogActions onCancel={onClose} submitLabel="Abater" saving={saving} />
      </form>
    </DebtDialog>
  );
}
