import { Trash2, CheckCircle2, MinusCircle, RefreshCw } from 'lucide-react';

import type { Debt } from '../../hooks/useDebts';
import { debtInstallment, daysUntilDue } from '../../lib/debtMath';
import { formatBRL } from '../../shared/types/money';
import { formatPercent } from '../../utils/formatters';
import { DebtPaymentHistory } from './debtPayments';

import { CATEGORY_LABELS } from './debtCategories';

function debtStatusColor(debt: Debt): 'red' | 'green' | 'yellow' {
  if (debt.paidInstallments >= debt.installments) return 'green';
  const days = daysUntilDue(debt.dueDayOfMonth);
  if (days <= 5) return 'red';
  return 'yellow';
}

const STATUS_CLASSES: Record<'red' | 'green' | 'yellow', string> = {
  red:    'border-red-500/40 bg-red-500/5',
  green:  'border-green-500/40 bg-green-500/5',
  yellow: 'border-yellow-500/40 bg-yellow-500/5',
};

const BADGE_CLASSES: Record<'red' | 'green' | 'yellow', string> = {
  red:    'text-red-400 bg-red-500/10',
  green:  'text-green-400 bg-green-500/10',
  yellow: 'text-yellow-400 bg-yellow-500/10',
};

interface DebtRowProps {
  debt:         Debt;
  onMarkPaid:   (debt: Debt) => void;
  onAbate?:     (debt: Debt) => void;
  onUpdateBalance?: (debt: Debt) => void;
  onDelete:     (debt: Debt) => void;
  isProcessing: boolean;
  /** Lote C: mostra o histórico de pagamentos (só no Supabase). */
  historyUid?:  string | undefined;
}

export function DebtRow({ debt, onMarkPaid, onAbate, onUpdateBalance, onDelete, isProcessing, historyUid }: DebtRowProps) {
  const color     = debtStatusColor(debt);
  const progress  = debt.installments > 0 ? debt.paidInstallments / debt.installments : 0;
  const installment = debtInstallment(debt);
  const isSac     = debt.amortization === 'sac';
  const dueDays   = daysUntilDue(debt.dueDayOfMonth);
  const dueLabel  = dueDays < 0
    ? `Venceu há ${Math.abs(dueDays)} ${dueDays === -1 ? 'dia' : 'dias'}`
    : dueDays === 0
      ? 'Vence hoje'
      : `Vence em ${dueDays} ${dueDays === 1 ? 'dia' : 'dias'}`;
  // Quitada pelas parcelas ou pelo saldo (um abatimento pode zerar o saldo antes da última parcela).
  const isPaid    = debt.paidInstallments >= debt.installments || debt.remainingCents <= 0;

  return (
    <div className={`relative rounded-xl border p-4 ${STATUS_CLASSES[color]} transition-colors`}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="min-w-0 grow basis-full max-sm:pr-10 sm:basis-0">
          <div className="flex items-center gap-2 mb-0.5 flex-wrap">
            <span className="break-words font-semibold text-quantum-fg">{debt.name}</span>
            <span className={`text-xs font-semibold px-2 py-0.5 rounded-full ${BADGE_CLASSES[color]}`}>
              {CATEGORY_LABELS[debt.category]}
            </span>
            {isPaid && (
              <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-green-400 bg-green-500/10">
                Quitado
              </span>
            )}
          </div>
          <p className="text-xs text-quantum-fgMuted">{debt.creditor}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {!isPaid && onAbate && debt.remainingCents > 0 && (
            <button
              type="button"
              onClick={() => onAbate(debt)}
              disabled={isProcessing}
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl border border-blue-500/40 text-blue-400 hover:bg-blue-500/10 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <MinusCircle className="w-3.5 h-3.5" aria-hidden="true" /> Abater pagamento
            </button>
          )}
          {!isPaid && onUpdateBalance && (
            <button
              type="button"
              onClick={() => onUpdateBalance(debt)}
              disabled={isProcessing}
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl text-quantum-fgMuted hover:text-quantum-fg text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" /> Atualizar saldo
            </button>
          )}
          {!isPaid && (
            <button
              onClick={() => onMarkPaid(debt)}
              disabled={isProcessing}
              title="Registrar pagamento"
              className="flex min-h-11 items-center gap-1 px-3 py-1.5 rounded-xl text-quantum-accent hover:bg-quantum-accent/10 text-xs font-semibold transition-colors disabled:opacity-50"
            >
              <CheckCircle2 className="w-3.5 h-3.5" aria-hidden="true" /> Paguei a parcela
            </button>
          )}
          <button
            onClick={() => onDelete(debt)}
            disabled={isProcessing}
            title="Excluir dívida"
            aria-label={`Excluir dívida ${debt.name}`}
            className="grid h-11 w-11 place-items-center rounded-xl text-red-400 max-sm:absolute max-sm:right-2 max-sm:top-2 hover:bg-red-500/10 transition-colors disabled:opacity-50"
          >
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Progress bar */}
      <div className="mt-3">
        <div className="flex justify-between text-xs text-quantum-fgMuted mb-1">
          <span>{debt.paidInstallments}/{debt.installments} parcelas pagas</span>
          <span>{Math.round(progress * 100)}%</span>
        </div>
        <div className="h-1.5 bg-quantum-border rounded-full overflow-hidden">
          <div
            className="h-full rounded-full bg-quantum-accent"
            style={{ width: `${Math.min(progress * 100, 100)}%` }}
          />
        </div>
      </div>

      {/* Details row */}
      <div className="mt-3 flex flex-wrap gap-3 text-xs text-quantum-fgMuted">
        <span>
          <span className="text-quantum-fg font-semibold">{formatBRL(debt.remainingCents)}</span> restante
        </span>
        <span>
          Parcela: <span className="text-quantum-fg font-semibold">{formatBRL(installment.totalCents)}</span>
          {!isPaid && !!debt.fixedPaymentCents && ' (valor combinado)'}
        </span>
        <span>
          Juros: <span className="text-quantum-fg font-semibold">{isSac ? `${formatPercent(debt.interestRate * 1200, 2)} a.a.` : `${formatPercent(debt.interestRate * 100, 2)} a.m.`}</span>
        </span>
        <span className={color === 'red' ? 'text-red-400 font-semibold' : ''}>
          {dueLabel} (dia {debt.dueDayOfMonth})
        </span>
      </div>

      {!isPaid && (isSac || installment.feeCents > 0) && (
        <p className="mt-2 text-xs text-quantum-fgMuted">
          Da próxima parcela, {formatBRL(installment.principalCents)} abatem a dívida e {formatBRL(installment.interestCents)} são juros
          {installment.feeCents > 0 && `, mais ${formatBRL(installment.feeCents)} de seguro e taxas`}.
        </p>
      )}

      {historyUid && <DebtPaymentHistory uid={historyUid} debtId={debt.id} refreshKey={`${debt.remainingCents}:${debt.paidInstallments}`} />}
    </div>
  );
}
