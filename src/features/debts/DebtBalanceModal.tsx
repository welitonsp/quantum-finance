import { useState, type FormEvent } from 'react';
import type { Debt, DebtUpdateDTO } from '../../hooks/useDebts';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import { DebtDialog, DebtField, DialogActions } from './DebtDialog';

export type DebtBalanceUpdate = Required<Pick<DebtUpdateDTO, 'remainingCents' | 'paidInstallments'>>;

const plain = (cents: Centavos) => formatBRL(cents).replace(/[^\d.,]/g, '');

/** Confere o que foi digitado contra os limites da dívida. Texto = erro para mostrar. */
export function parseDebtBalance(debt: Pick<Debt, 'totalCents' | 'installments' | 'paidInstallments' | 'fixedPaymentCents'>, balance: string, left: string): DebtBalanceUpdate | string {
  let remainingCents: Centavos;
  try {
    remainingCents = toCentavos(balance);
  } catch {
    return 'Saldo inválido';
  }
  if (remainingCents <= 0) return 'O saldo deve ser maior que zero';
  if (remainingCents > debt.totalCents) return `O saldo não pode passar do valor total de ${formatBRL(debt.totalCents)}`;
  // Valor fixo: o banco recalcula as parcelas que faltam pelo saldo.
  if (debt.fixedPaymentCents) return { remainingCents, paidInstallments: debt.paidInstallments };
  if (!/^\d{1,3}$/.test(left.trim())) return 'Informe quantas parcelas faltam';
  const remaining = Number(left);
  if (remaining < 1 || remaining > debt.installments) return `As parcelas que faltam vão de 1 a ${debt.installments}`;
  return { remainingCents, paidInstallments: debt.installments - remaining };
}

/**
 * Acerta o saldo com o valor informado pelo banco. Financiamentos têm correção
 * mensal, então o saldo do app se afasta aos poucos do saldo do contrato.
 */
export default function DebtBalanceModal({ debt, onClose, onConfirm }: {
  debt: Debt;
  onClose: () => void;
  onConfirm: (debt: Debt, update: DebtBalanceUpdate) => Promise<void>;
}) {
  const [balance, setBalance] = useState(() => plain(debt.remainingCents));
  const [left, setLeft] = useState(() => String(debt.installments - debt.paidInstallments));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const update = parseDebtBalance(debt, balance, left);
    if (typeof update === 'string') { setError(update); return; }
    setError('');
    setSaving(true);
    try {
      await onConfirm(debt, update);
      onClose();
    } catch {
      setError('Não foi possível atualizar o saldo. Tente de novo.');
      setSaving(false);
    }
  };

  return (
    <DebtDialog label="Atualizar saldo" busy={saving} onClose={onClose}>
      <div>
        <h2 className="text-lg font-semibold">Atualizar saldo</h2>
        <p className="text-xs text-quantum-fgMuted">{debt.name}. {debt.fixedPaymentCents ? 'Informe quanto ainda falta pagar hoje.' : 'Use os números que o banco mostra hoje.'} Isso não registra pagamento.</p>
      </div>
      <form onSubmit={e => { void handleSubmit(e); }} noValidate className="space-y-4">
        <DebtField id="debt-balance" label="Saldo devedor (R$)" inputMode="decimal" value={balance} onChange={e => setBalance(e.target.value)} />
        {!debt.fixedPaymentCents && (
          <DebtField id="debt-left" label="Parcelas que faltam" inputMode="numeric" value={left} onChange={e => setLeft(e.target.value)} />
        )}
        {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
        <DialogActions onCancel={onClose} submitLabel="Atualizar" saving={saving} />
      </form>
    </DebtDialog>
  );
}
