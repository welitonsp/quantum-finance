import React, { useState, useRef, useEffect } from 'react';
import { motion } from 'framer-motion';
import { Banknote, X, Save } from 'lucide-react';
import toast from 'react-hot-toast';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import { formatBRL } from '../../../shared/types/money';
import type { CreditCardWithMetrics, Account } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

import { formatDataFatura } from './cardDates';

interface PayInvoiceModalProps {
  card:        CreditCardWithMetrics;
  /** Fatura já escolhida (YYYY-MM), quando o pagamento parte da tela de faturas. */
  initialMonth?: string;
  accounts:    Account[];
  onClose:     () => void;
  onPay:       (cardId: string, amountCents: Centavos, fromAccountId: string, invoiceMonth: string) => Promise<void>;
}

export function PayInvoiceModal({ card, initialMonth, accounts, onClose, onPay }: PayInvoiceModalProps) {
  const [fromAccountId, setFromAccountId] = useState('');
  const [invoiceMonth, setInvoiceMonth] = useState(() =>
    initialMonth && card.metrics.invoicePaymentOptions.some(o => o.competencia === initialMonth) ? initialMonth : '');
  const [isSubmitting,  setIsSubmitting]  = useState(false);
  const selectRef = useRef<HTMLSelectElement>(null);
  const requestPending = useRef(false);

  useEffect(() => { selectRef.current?.focus(); }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const payableAccounts = accounts.filter(a => a.type !== 'cartao');
  const selectedInvoice = card.metrics.invoicePaymentOptions.find(option => option.competencia === invoiceMonth);
  const canSubmit = Boolean(fromAccountId && selectedInvoice) && !isSubmitting;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || !selectedInvoice || requestPending.current) return;
    requestPending.current = true;
    setIsSubmitting(true);
    try {
      await onPay(card.id, selectedInvoice.netCents, fromAccountId, selectedInvoice.competencia);
      toast.success('Pagamento registrado!');
      onClose();
    } catch (err) {
      logSanitizedFirebaseError('invoice_payment', err);
      toast.error('Não foi possível registrar. Confira a fatura e a conta selecionadas.');
    } finally {
      requestPending.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <motion.div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
    >
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <motion.div
        className="relative w-full max-w-sm bg-quantum-bg border border-quantum-border rounded-2xl shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-contain"
        initial={{ opacity: 0, y: 32, scale: 0.97 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 20, scale: 0.96 }}
        role="dialog"
        aria-modal="true"
        aria-label="Pagar fatura"
      >
        <div className="flex items-center justify-between px-5 pt-5 pb-4 border-b border-quantum-border">
          <div className="flex items-center gap-2">
            <Banknote className="w-5 h-5 text-blue-400" />
            <h2 className="text-sm font-semibold text-quantum-fg">Pagar fatura — {card.name}</h2>
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-quantum-fgMuted hover:text-quantum-fg transition-colors" aria-label="Fechar">
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="px-5 pb-5 pt-4 space-y-4">
          <div>
            <label htmlFor="pi-invoice" className="block text-xs font-medium text-quantum-fgMuted mb-1.5">
              Qual fatura você pagou?
            </label>
            <select
              id="pi-invoice"
              ref={selectRef}
              value={selectedInvoice?.competencia ?? ''}
              onChange={e => setInvoiceMonth(e.target.value)}
              aria-describedby="pi-invoice-help"
              disabled={isSubmitting}
              required
              className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
            >
              <option value="">Selecione a fatura</option>
              {card.metrics.invoicePaymentOptions.map(option => (
                <option key={option.competencia} value={option.competencia}>
                  {option.status === 'open' ? 'Aberta · fecha em' : 'Fechada em'} {formatDataFatura(option.closingDateISO)}
                  {option.dueDateISO ? ` · venc. ${formatDataFatura(option.dueDateISO)}` : ''}
                  {option.status === 'past-due-date' ? ' · confira com o emissor' : ''}
                </option>
              ))}
            </select>
            <p id="pi-invoice-help" className="mt-2 text-xs text-quantum-fgMuted">
              Confira a data e o valor no emissor. O Quantum registra o pagamento, mas não envia dinheiro.
            </p>
          </div>

          {selectedInvoice && (
            <div className="flex justify-between items-center p-3 bg-quantum-bgSecondary rounded-xl">
              <span className="text-xs text-quantum-fgMuted">Saldo pelos lançamentos</span>
              <output className="text-sm font-semibold text-quantum-red font-mono">
                {formatBRL(selectedInvoice.netCents)}
              </output>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="pi-from">
              Conta de origem
            </label>
            <select
              id="pi-from"
              disabled={isSubmitting}
              value={fromAccountId}
              onChange={e => setFromAccountId(e.target.value)}
              className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              required
            >
              <option value="">Selecione a conta</option>
              {payableAccounts.map(a => (
                <option key={a.id} value={a.id}>{a.name}</option>
              ))}
            </select>
          </div>

          <button
            type="submit"
            disabled={!canSubmit}
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {isSubmitting ? 'Registrando...' : <><Save className="w-4 h-4" />Confirmar pagamento</>}
          </button>
        </form>
      </motion.div>
    </motion.div>
  );
}
