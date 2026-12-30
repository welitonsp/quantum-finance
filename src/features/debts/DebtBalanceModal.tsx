import { useState } from 'react';
import { Loader2 } from 'lucide-react';
import type { Debt, DebtUpdateDTO } from '../../hooks/useDebts';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';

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

  const handleSubmit = async (e: React.FormEvent) => {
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

  const inputClass = 'w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg focus:outline-none focus:border-quantum-accent/50';
  const labelClass = 'block text-xs font-semibold text-quantum-fgMuted mb-1';

  return (
    <div role="dialog" aria-modal="true" aria-label="Atualizar saldo"
      className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4">
      <div className="bg-quantum-card w-full max-w-sm rounded-xl p-6 border border-quantum-border space-y-4">
        <div>
          <h2 className="text-lg font-semibold text-quantum-fg">Atualizar saldo</h2>
          <p className="text-xs text-quantum-fgMuted">{debt.name}. {debt.fixedPaymentCents ? 'Informe quanto ainda falta pagar hoje.' : 'Use os números que o banco mostra hoje.'} Isso não registra pagamento.</p>
        </div>
        <form onSubmit={(e) => { void handleSubmit(e); }} noValidate className="space-y-4">
          <div>
            <label htmlFor="debt-balance" className={labelClass}>Saldo devedor (R$)</label>
            <input id="debt-balance" inputMode="decimal" value={balance} onChange={e => setBalance(e.target.value)} className={inputClass} />
          </div>
          {!debt.fixedPaymentCents && <div>
            <label htmlFor="debt-left" className={labelClass}>Parcelas que faltam</label>
            <input id="debt-left" inputMode="numeric" value={left} onChange={e => setLeft(e.target.value)} className={inputClass} />
          </div>}
          {error && <p role="alert" className="text-xs text-red-400">{error}</p>}
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="px-4 py-2 rounded-xl text-sm font-semibold text-quantum-fgMuted hover:text-quantum-fg">
              Cancelar
            </button>
            <button type="submit" disabled={saving} className="px-4 py-2 rounded-xl text-sm font-semibold bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] disabled:opacity-50 flex items-center gap-2">
              {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
              Atualizar
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
