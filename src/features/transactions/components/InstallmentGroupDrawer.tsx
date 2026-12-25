// src/features/transactions/components/InstallmentGroupDrawer.tsx
// Drawer que exibe todas as parcelas de um grupo e permite cancelar as futuras.
import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, CreditCard, CheckCircle, Clock, Trash2, AlertTriangle } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import { FirestoreService } from '../../../shared/services/FirestoreService';
import { formatBRL } from '../../../shared/types/money';
import { getTransactionAbsCentavos } from '../../../utils/transactionUtils';
import { useDialogFocus } from '../../../shared/lib/useDialogFocus';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';

interface Props {
  uid:        string;
  groupId:    string;
  onClose:    () => void;
  onCanceled: () => void;
}

function isFuture(dateStr: string | undefined): boolean {
  if (!dateStr) return false;
  const today = new Date().toLocaleDateString('sv-SE');
  return dateStr > today;
}

export default function InstallmentGroupDrawer({ uid, groupId, onClose, onCanceled }: Props) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef<HTMLButtonElement>(null);
  useDialogFocus(panelRef);
  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const [installments, setInstallments] = useState<Transaction[]>([]);
  const [loading,      setLoading]      = useState(true);
  const [canceling,    setCanceling]    = useState(false);
  const [confirmFrom,  setConfirmFrom]  = useState<number | null>(null);
  const [error,        setError]        = useState('');

  useEffect(() => {
    setLoading(true);
    FirestoreService.getInstallmentGroup(uid, groupId)
      .then(setInstallments)
      .catch(err => logSanitizedFirebaseError('installment_group_load', err))
      .finally(() => setLoading(false));
  }, [uid, groupId]);

  const handleCancel = useCallback(async (fromIndex: number) => {
    setCanceling(true);
    setError('');
    try {
      await FirestoreService.cancelRemainingInstallments(uid, groupId, fromIndex);
      onCanceled();
      onClose();
    } catch (err) {
      setError('Erro ao cancelar parcelas. Tente novamente.');
      if (import.meta.env.DEV) console.warn('[InstallmentGroupDrawer] cancelRemainingInstallments error', err);
    } finally {
      setCanceling(false);
      setConfirmFrom(null);
    }
  }, [uid, groupId, onCanceled, onClose]);

  const total       = installments[0]?.installmentCount ?? installments.length;
  const totalCents  = installments[0]?.installmentTotalCents ?? 0;
  const futureTxs   = installments.filter(tx => isFuture(tx.date));
  const paidTxs     = installments.filter(tx => !isFuture(tx.date));

  return (
    <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4"
        style={{ background: 'rgba(2,6,23,0.82)', backdropFilter: 'blur(6px)' }}
        onClick={e => { if (e.target === e.currentTarget) onClose(); }}
      >
        <motion.div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label="Parcelamento"
          initial={{ opacity: 0, y: 40, scale: 0.97 }}
          animate={{ opacity: 1, y: 0,  scale: 1, transition: { type: 'spring', stiffness: 340, damping: 28 } }}
          exit={{ opacity: 0, y: 24, scale: 0.96, transition: { duration: 0.18 } }}
          className="relative w-full sm:max-w-lg bg-quantum-card border border-quantum-border rounded-t-3xl sm:rounded-2xl shadow-2xl overflow-hidden max-h-[90vh] flex flex-col"
          onClick={e => e.stopPropagation()}
        >

          <div className="flex justify-center pt-3 pb-1 sm:hidden">
            <div className="w-10 h-1 rounded-full bg-quantum-border" />
          </div>

          <div className="flex items-center justify-between px-6 pt-5 pb-4 shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-quantum-bgSecondary flex items-center justify-center">
                <CreditCard className="w-5 h-5 text-quantum-fgMuted" />
              </div>
              <div>
                <h2 className="text-base font-semibold text-quantum-fg leading-tight">Parcelamento</h2>
                <p className="text-xs text-quantum-fgMuted">
                  {total} parcelas · {totalCents > 0 ? formatBRL(totalCents) : '—'} total
                </p>
              </div>
            </div>
            <button ref={closeRef} onClick={onClose} aria-label="Fechar parcelamento" className="w-8 h-8 rounded-lg flex items-center justify-center text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>

          {/* Error */}
          <AnimatePresence>
            {error && (
              <motion.div
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                role="alert"
                className="mx-6 mb-3 px-4 py-3 bg-red-500/10 border border-red-500/30 rounded-xl flex items-center gap-2.5 text-red-400 text-sm"
              >
                <AlertTriangle className="w-4 h-4 shrink-0" />{error}
              </motion.div>
            )}
          </AnimatePresence>

          {/* Content */}
          <div className="flex-1 overflow-y-auto px-6 pb-6 space-y-2">
            {loading ? (
              <div role="status" className="py-12 text-center text-quantum-fgMuted text-sm">Carregando parcelas…</div>
            ) : installments.length === 0 ? (
              <div className="py-12 text-center text-quantum-fgMuted text-sm">Nenhuma parcela encontrada.</div>
            ) : (
              installments.map(tx => {
                const future  = isFuture(tx.date);
                const idx     = tx.installmentIndex ?? 0;
                const cents   = getTransactionAbsCentavos(tx);
                const isConfirmTarget = confirmFrom === idx;

                return (
                  <div
                    key={tx.id}
                    className={`flex items-center gap-3 p-3 rounded-xl border transition-colors ${
                      future
                        ? 'bg-quantum-bgSecondary/40 border-quantum-border'
                        : 'bg-emerald-500/5 border-emerald-500/15'
                    }`}
                  >
                    <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${future ? 'bg-quantum-bgSecondary text-quantum-fgMuted' : 'bg-emerald-500/15 text-emerald-400'}`}>
                      {future ? <Clock className="w-3.5 h-3.5" /> : <CheckCircle className="w-3.5 h-3.5" />}
                    </div>

                    <div className="flex-1 min-w-0">
                      <p className="text-sm font-semibold text-quantum-fg truncate">{tx.description}</p>
                      <p className="text-xs text-quantum-fgMuted">{tx.date} · Parcela {idx}/{total}</p>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <span className="font-mono text-sm font-semibold text-quantum-fg">
                        {formatBRL(cents)}
                      </span>

                      {future && (
                        isConfirmTarget ? (
                          <div className="flex items-center gap-1">
                            <button
                              onClick={() => void handleCancel(idx - 1)}
                              disabled={canceling}
                              className="text-xs font-semibold px-2 py-1 rounded-lg bg-red-500/20 border border-red-500/40 text-red-300 hover:bg-red-500/30 transition-colors disabled:opacity-50"
                            >
                              {canceling ? '…' : 'Confirmar'}
                            </button>
                            <button
                              onClick={() => setConfirmFrom(null)}
                              disabled={canceling}
                              className="text-xs font-semibold px-2 py-1 rounded-lg bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted hover:text-quantum-fg transition-colors"
                            >
                              Não
                            </button>
                          </div>
                        ) : (
                          <button
                            onClick={() => setConfirmFrom(idx)}
                            title={`Cancelar parcela ${idx} e seguintes`}
                            aria-label={`Cancelar parcela ${idx} e seguintes`}
                            className="p-1.5 rounded-lg text-quantum-fgMuted hover:text-red-400 hover:bg-red-500/10 transition-colors"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Footer summary */}
          {!loading && installments.length > 0 && (
            <div className="shrink-0 border-t border-quantum-border px-6 py-4 flex items-center justify-between gap-4 bg-quantum-bgSecondary/30">
              <div className="text-xs text-quantum-fgMuted">
                <span className="text-emerald-400 font-semibold">{paidTxs.length} pagas</span>
                {futureTxs.length > 0 && <span className="ml-2 text-quantum-fgMuted font-semibold">{futureTxs.length} futuras</span>}
              </div>
              {futureTxs.length > 0 && (
                <p className="text-xs text-quantum-fgMuted">
                  Clique em <Trash2 className="inline w-3 h-3" /> numa parcela futura para cancelar ela e as seguintes.
                </p>
              )}
            </div>
          )}
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
