import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Loader2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL } from '../../shared/types/money';
import {
  DEBT_PAYMENT_SOURCE_LABELS, DebtPaymentError, listDebtPayments, paidOnLabel, undoDebtPayment, type DebtPayment,
} from './debtPayments';

/**
 * Histórico de pagamentos de uma dívida, carregado só quando aberto.
 * refreshKey muda quando o saldo ou as parcelas da dívida mudam (um pagamento
 * registrado ou desfeito em qualquer lugar): com o histórico aberto, recarrega.
 */
export function DebtPaymentHistory({ uid, debtId, refreshKey }: { uid: string; debtId: string; refreshKey?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [payments, setPayments] = useState<DebtPayment[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setPayments(await listDebtPayments(debtId));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [debtId]);

  const lastKey = useRef(refreshKey);
  useEffect(() => {
    if (lastKey.current === refreshKey) return;
    lastKey.current = refreshKey;
    if (open) void load();
  }, [refreshKey, open, load]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    setConfirmId(null);
    if (next) void load();
  };

  const undo = async (payment: DebtPayment) => {
    setUndoingId(payment.id);
    try {
      const { transactionRemoved } = await undoDebtPayment(uid, payment.id);
      toast.success(transactionRemoved
        ? 'Pagamento desfeito. O valor voltou ao saldo e o lançamento criado com ele foi excluído.'
        : 'Pagamento desfeito. O valor voltou ao saldo.');
      setConfirmId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof DebtPaymentError ? err.message : 'Não foi possível desfazer.');
    } finally {
      setUndoingId(null);
    }
  };

  return (
    <div className="mt-3 border-t border-quantum-border/60 pt-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex min-h-11 items-center gap-1 text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg"
      >
        <History className="w-3.5 h-3.5" aria-hidden="true" />
        {open ? 'Esconder pagamentos' : 'Ver pagamentos'}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5" data-testid="debt-payment-history">
          {loading && payments === null && (
            <p role="status" className="text-xs text-quantum-fgMuted flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Carregando pagamentos…
            </p>
          )}
          {failed && <p role="alert" className="text-xs text-red-400">Não foi possível carregar o histórico.</p>}
          {payments !== null && payments.length === 0 && !failed && (
            <p className="text-xs text-quantum-fgMuted">Nenhum pagamento abatido ainda.</p>
          )}
          {payments?.map(p => {
            const undone = p.undoneAt !== null;
            return (
              <div key={p.id} className={`flex items-center justify-between gap-2 text-xs ${undone ? 'opacity-60' : ''}`}>
                <div className="min-w-0">
                  <span className={`font-semibold text-quantum-fg ${undone ? 'line-through' : ''}`}>{formatBRL(p.appliedCents)}</span>
                  <span className="text-quantum-fgMuted"> · {paidOnLabel(p.paidOn)} · {DEBT_PAYMENT_SOURCE_LABELS[p.source]}</span>
                  {p.installmentApplied && <span className="text-quantum-fgMuted"> · 1 parcela</span>}
                  {p.note && <span className="text-quantum-fgMuted"> · {p.note}</span>}
                </div>
                {undone ? (
                  <span className="shrink-0 text-quantum-fgMuted">Desfeito</span>
                ) : confirmId === p.id ? (
                  <span className="shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void undo(p)}
                      disabled={undoingId === p.id}
                      className="font-semibold text-red-400 hover:underline disabled:opacity-50"
                    >
                      Confirmar
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="text-quantum-fgMuted hover:text-quantum-fg">
                      Manter
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmId(p.id)}
                    className="shrink-0 flex items-center gap-1 text-quantum-fgMuted hover:text-quantum-fg"
                    aria-label={`Desfazer pagamento de ${formatBRL(p.appliedCents)} em ${paidOnLabel(p.paidOn)}`}
                  >
                    <Undo2 className="w-3 h-3" aria-hidden="true" /> Desfazer
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
