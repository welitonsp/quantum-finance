import type { Debt } from '../../hooks/useDebts';
import { moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { formatBRL } from '../../shared/types/money';
import { DebtDialog } from './DebtDialog';

/** Excluir apaga a dívida e o histórico de parcelas: sempre pede confirmação. */
export function DeleteDebtDialog({ debt, busy, onClose, onConfirm }: {
  debt: Debt;
  busy: boolean;
  onClose: () => void;
  onConfirm: () => void;
}) {
  return (
    <DebtDialog label="Confirmar exclusão da dívida" busy={busy} onClose={onClose}>
      <div>
        <h2 className="text-lg font-semibold">Excluir dívida?</h2>
        <p className="mt-1 text-xs text-quantum-fgMuted">A dívida e o registro das parcelas pagas serão apagados. Não dá para desfazer.</p>
      </div>
      <div className="rounded-xl border border-quantum-border bg-quantum-bg p-4">
        <p className="break-words font-semibold">{debt.name}</p>
        <p className="mt-1 font-mono text-xs text-red-400">{formatBRL(debt.remainingCents)} restantes</p>
      </div>
      <div className="flex gap-3">
        <button type="button" onClick={onClose} disabled={busy} className={`flex-1 ${moduleSecondaryButton}`}>Cancelar</button>
        <button type="button" onClick={onConfirm} disabled={busy}
          className="min-h-11 flex-1 rounded-[10px] bg-red-600 text-sm font-medium text-white transition-colors hover:bg-red-500 disabled:opacity-50">
          Excluir
        </button>
      </div>
    </DebtDialog>
  );
}
