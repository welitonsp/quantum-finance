import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Debt, DebtUpdateDTO } from '../../hooks/useDebts';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import { todayLocalISO } from '../../shared/lib/txDate';

/** O que a pessoa confirmou no modal. */
export interface DebtPaymentInput {
  amountCents: Centavos;
  countsInstallment: boolean;
  paidOn: string;
}

/**
 * Dívidas · lote B — abater um pagamento digitado à mão.
 * Puro: o saldo cai pelo valor pago (nunca abaixo de zero) e, se marcado,
 * conta uma parcela paga. Quitada quando o saldo zera ou as parcelas acabam.
 */
export function applyDebtPayment(debt: Pick<Debt, 'remainingCents' | 'installments' | 'paidInstallments'>,
  amountCents: Centavos, countsInstallment: boolean): Required<Pick<DebtUpdateDTO, 'remainingCents' | 'paidInstallments' | 'active'>> {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new RangeError('Valor do pagamento inválido.');
  const remainingCents = Math.max(0, debt.remainingCents - amountCents) as Centavos;
  const paidInstallments = countsInstallment ? Math.min(debt.installments, debt.paidInstallments + 1) : debt.paidInstallments;
  // A última parcela só conta se quitar o saldo; senão a dívida sumiria das ativas devendo dinheiro.
  if (remainingCents > 0 && paidInstallments >= debt.installments && paidInstallments > debt.paidInstallments) {
    throw new RangeError('A última parcela precisa quitar o saldo.');
  }
  return { remainingCents, paidInstallments, active: !(remainingCents === 0 || paidInstallments >= debt.installments) };
}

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

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    let cents: Centavos;
    try {
      cents = toCentavos(amount);
    } catch {
      setError('Valor inválido');
      return;
    }
    if (cents <= 0) { setError('Valor deve ser positivo'); return; }
    if (cents > debt.remainingCents) { setError(`Valor maior que o saldo de ${formatBRL(debt.remainingCents)}`); return; }
    // Valor combinado: pagar menos na última só deixa o resto para o mês seguinte.
    if (countsInstallment && !debt.fixedPaymentCents && debt.paidInstallments + 1 >= debt.installments && cents < debt.remainingCents) {
      setError(`A última parcela precisa quitar o saldo de ${formatBRL(debt.remainingCents)}. Para um pagamento parcial, desmarque "Contar como parcela paga".`);
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(paidOn)) { setError('Informe a data do pagamento'); return; }
    setError('');
    setSaving(true);
    try {
      await onConfirm(debt, { amountCents: cents, countsInstallment, paidOn });
      onClose();
    } catch (err) {
      setError(err instanceof Error && err.name === 'DebtPaymentError'
        ? err.message
        : 'Não foi possível abater o pagamento. Tente de novo.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Abater pagamento"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4"
    >
      <div className="bg-quantum-card w-full max-w-sm rounded-xl p-6 border border-quantum-border space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-quantum-fg">Abater pagamento</h2>
          <p className="text-xs text-quantum-fgMuted">{debt.name} · saldo {formatBRL(debt.remainingCents)}</p>
        </div>
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="debt-payment-amount" className="block text-xs font-semibold text-quantum-fgMuted mb-1">Valor pago (R$)</label>
            <input
              id="debt-payment-amount"
              inputMode="decimal"
              placeholder="0,00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50"
            />
            {error && <p role="alert" className="text-xs text-red-400 mt-1">{error}</p>}
          </div>
          <div>
            <label htmlFor="debt-payment-date" className="block text-xs font-semibold text-quantum-fgMuted mb-1">Data do pagamento</label>
            <input
              id="debt-payment-date"
              type="date"
              value={paidOn}
              onChange={e => setPaidOn(e.target.value)}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/50"
            />
          </div>
          {debt.paidInstallments < debt.installments && (
            <label className="flex items-center gap-2 text-sm text-quantum-fg">
              <input type="checkbox" checked={countsInstallment} onChange={e => setCountsInstallment(e.target.checked)} />
              Contar como parcela paga ({debt.paidInstallments + 1} de {debt.installments})
            </label>
          )}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-semibold text-quantum-fgMuted hover:text-quantum-fg">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-semibold bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] disabled:opacity-50 flex items-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Abater
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
