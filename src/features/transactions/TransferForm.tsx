import { useState, useEffect, useRef, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Save, ArrowRightLeft, AlertCircle, CheckCircle } from 'lucide-react';
import { toCentavos, fromCentavos, formatBRL, type Centavos } from '../../shared/types/money';
import { FirestoreService, type TransferCreateDTO } from '../../shared/services/FirestoreService';
import { TransferOutcomeUnknownError } from '../../shared/services/transferRepo';
import type { Account } from '../../shared/types/transaction';

const backdropVariants = { hidden: { opacity: 0 }, visible: { opacity: 1 } };
const panelVariants = {
  hidden:  { opacity: 0, y: 40, scale: 0.97 },
  visible: { opacity: 1, y: 0,  scale: 1,   transition: { type: 'spring' as const, stiffness: 340, damping: 28 } },
  exit:    { opacity: 0, y: 24, scale: 0.96, transition: { duration: 0.18 } },
};

export interface TransferInitialValues {
  toAccountId?: string;
  valueCents?:  Centavos;
  description?: string;
}

interface Props {
  uid:            string;
  accounts:       Account[];
  onClose:        () => void;
  initialValues?: TransferInitialValues;
}

type TransferAttempt = {
  uid: string;
  dto: TransferCreateDTO;
  key: string;
  fromName: string;
  toName: string;
};

function formatFormMoney(raw: string): string | null {
  if (!raw.trim()) return null;
  try {
    const cents = toCentavos(raw);
    if (cents <= 0) return null;
    return formatBRL(cents);
  } catch {
    return null;
  }
}

export default function TransferForm({ uid, accounts, onClose, initialValues }: Props) {
  const today = new Date().toLocaleDateString('sv-SE');

  const initValue = initialValues?.valueCents
    ? fromCentavos(initialValues.valueCents).toFixed(2)
    : '';

  const [fromAccountId, setFromAccountId] = useState('');
  const [toAccountId,   setToAccountId]   = useState(initialValues?.toAccountId ?? '');
  const [value,         setValue]         = useState(initValue);
  const [date,          setDate]          = useState(today);
  const [description,   setDescription]   = useState(initialValues?.description ?? '');
  const [isSubmitting,  setIsSubmitting]  = useState(false);
  const [error,         setError]         = useState('');
  const [saved,         setSaved]         = useState(false);
  const [pending, setPendingState] = useState<TransferAttempt>();
  // Espelho síncrono do envio pendente: um Esc que chega antes do re-render já
  // enxerga a tentativa em aberto e pede confirmação em vez de fechar.
  const pendingRef = useRef<TransferAttempt | undefined>(undefined);
  const setPending = useCallback((attempt: TransferAttempt | undefined) => {
    pendingRef.current = attempt;
    setPendingState(attempt);
  }, []);
  const [exitKey, setExitKey] = useState<string>();
  const submissionLocked = useRef(false);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const retry = pending?.uid === uid ? pending : undefined;
  const askingToLeave = retry !== undefined && exitKey === retry.key;
  const close = useCallback(() => {
    if (submissionLocked.current && !saved) return;
    const open = pendingRef.current?.uid === uid ? pendingRef.current : undefined;
    if (open) {
      setExitKey(open.key);
    } else {
      onClose();
    }
  }, [onClose, saved, uid]);

  const valueRef = useRef<HTMLInputElement>(null);
  const leaveCancelRef = useRef<HTMLButtonElement>(null);
  const submitRef = useRef<HTMLButtonElement>(null);

  const keepReviewing = useCallback(() => {
    setExitKey(undefined);
    submitRef.current?.focus();
  }, []);

  useEffect(() => {
    if (askingToLeave) leaveCancelRef.current?.focus();
  }, [askingToLeave]);

  useEffect(() => {
    valueRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (askingToLeave) keepReviewing();
      else close();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [askingToLeave, close, keepReviewing]);

  useEffect(() => () => clearTimeout(closeTimer.current), []);

  const originAccounts      = accounts.filter(a => a.type !== 'cartao');
  const destinationAccounts = accounts;

  const preview = formatFormMoney(value);
  const sameAccount = fromAccountId && toAccountId && fromAccountId === toAccountId;
  const fieldsDisabled = Boolean(retry) || isSubmitting || saved;
  const origin = originAccounts.find(a => a.id === fromAccountId);
  const destination = destinationAccounts.find(a => a.id === toAccountId);
  const unavailableOrigin = !!fromAccountId && !origin;
  const unavailableDestination = !!toAccountId && !destination;
  const accountWarning = !fieldsDisabled && (unavailableOrigin || unavailableDestination)
    ? unavailableOrigin && unavailableDestination
      ? 'As contas de origem e de destino não estão mais disponíveis. Escolha outras contas.'
      : unavailableOrigin
        ? 'A conta de origem não está mais disponível. Escolha outra conta.'
        : 'A conta de destino não está mais disponível. Escolha outra conta.'
    : null;
  const canSubmit = !!origin && !!destination && !sameAccount && value.trim() && date;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if ((!canSubmit && !retry) || submissionLocked.current || saved) return;
    setError('');
    setExitKey(undefined);

    let attempt = retry;
    if (!attempt) {
      if (!origin || !destination) return;
      let cents: Centavos;
      try {
        cents = toCentavos(value);
        if (cents <= 0) throw new Error('Valor deve ser positivo.');
      } catch {
        setError('Valor inválido. Use vírgula para centavos (ex: 1.500,00).');
        return;
      }
      const dto: TransferCreateDTO = {
        fromAccountId,
        toAccountId,
        value_cents: cents,
        date,
        ...(description.trim() ? { description: description.trim() } : {}),
      };
      attempt = { uid, dto, key: crypto.randomUUID(), fromName: origin.name, toName: destination.name };
    }

    submissionLocked.current = true;
    setIsSubmitting(true);
    let completed = false;
    try {
      await FirestoreService.createTransferWithHistory(attempt.uid, attempt.dto, attempt.key);
      completed = true;
      setPending(undefined);
      setSaved(true);
      closeTimer.current = setTimeout(onClose, 1200);
    } catch (err) {
      if (retry || err instanceof TransferOutcomeUnknownError) {
        // Um erro posterior não prova que o envio anterior falhou.
        setPending(attempt);
        setError(new TransferOutcomeUnknownError().message);
      } else {
        setError('Erro ao registrar transferência. Tente novamente.');
      }
      if (import.meta.env.DEV) {
        console.warn('[TransferForm] createTransferWithHistory:', err);
      }
    } finally {
      if (!completed) submissionLocked.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      <motion.div
        className="fixed inset-0 z-50 flex items-center justify-center p-4"
        variants={backdropVariants}
        initial="hidden"
        animate="visible"
        exit="hidden"
      >
        <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" onClick={close} aria-hidden="true" />

        <motion.div
          className="relative w-full max-w-md bg-quantum-bg border border-quantum-border rounded-2xl shadow-2xl max-h-[92dvh] overflow-y-auto overscroll-contain"
          variants={panelVariants}
          initial="hidden"
          animate="visible"
          exit="exit"
          role="dialog"
          aria-modal="true"
          aria-label="Nova transferência"
        >
          {/* Header */}
          <div className="flex items-center justify-between px-6 pt-6 pb-4 border-b border-quantum-border">
            <div className="flex items-center gap-2">
              <ArrowRightLeft className="w-5 h-5 text-blue-400" />
              <h2 className="text-base font-semibold text-quantum-fg">Nova Transferência</h2>
            </div>
            <button
              type="button"
              onClick={close}
              className="p-1.5 rounded-lg text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-card transition-colors"
              aria-label="Fechar"
              disabled={isSubmitting}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="px-6 pb-6 pt-5 space-y-4">
            {/* Valor */}
            <div>
              <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="tf-value">
                Valor
              </label>
              <div className="relative">
                <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-quantum-fgMuted">R$</span>
                <input
                  id="tf-value"
                  disabled={fieldsDisabled}
                  ref={valueRef}
                  type="text"
                  inputMode="decimal"
                  placeholder="0,00"
                  value={value}
                  onChange={e => setValue(e.target.value)}
                  className="w-full pl-9 pr-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg placeholder:text-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                  required
                />
              </div>
              {preview && (
                <p className="text-xs text-blue-400 mt-1 pl-1">{preview}</p>
              )}
            </div>

            {/* Data */}
            <div>
              <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="tf-date">
                Data
              </label>
              <input
                id="tf-date"
                disabled={fieldsDisabled}
                type="date"
                value={date}
                onChange={e => setDate(e.target.value)}
                className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                required
              />
            </div>

            {/* Conta origem */}
            <div>
              <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="tf-from">
                Conta de origem
              </label>
              <select
                id="tf-from"
                disabled={fieldsDisabled}
                value={retry ? retry.dto.fromAccountId : origin ? fromAccountId : ''}
                onChange={e => setFromAccountId(e.target.value)}
                className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                required
              >
                <option value="">Selecione a conta de origem</option>
                {retry
                  ? <option value={retry.dto.fromAccountId}>{retry.fromName}</option>
                  : originAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
            </div>

            {/* Conta destino */}
            <div>
              <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="tf-to">
                Conta de destino
              </label>
              <select
                id="tf-to"
                disabled={fieldsDisabled}
                value={retry ? retry.dto.toAccountId : destination ? toAccountId : ''}
                onChange={e => setToAccountId(e.target.value)}
                className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg focus:outline-none focus:ring-2 focus:ring-blue-500/50"
                required
              >
                <option value="">Selecione a conta de destino</option>
                {retry
                  ? <option value={retry.dto.toAccountId}>{retry.toName}</option>
                  : destinationAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
              </select>
              {sameAccount && (
                <p className="text-xs text-red-400 mt-1 pl-1">Origem e destino não podem ser iguais.</p>
              )}
            </div>

            {/* Descrição opcional */}
            <div>
              <label className="block text-xs font-medium text-quantum-fgMuted mb-1.5" htmlFor="tf-desc">
                Descrição <span className="text-quantum-fgMuted/60">(opcional)</span>
              </label>
              <input
                id="tf-desc"
                disabled={fieldsDisabled}
                type="text"
                placeholder="Transferência"
                maxLength={160}
                value={description}
                onChange={e => setDescription(e.target.value)}
                className="w-full px-3 py-2.5 bg-quantum-card border border-quantum-border rounded-xl text-sm text-quantum-fg placeholder:text-quantum-fgMuted focus:outline-none focus:ring-2 focus:ring-blue-500/50"
              />
            </div>

            {accountWarning && <p role="alert" className="text-xs text-red-300">{accountWarning}</p>}
            {askingToLeave && (
              <div role="group" aria-label="Sair com transferência pendente" className="space-y-2 rounded-xl border border-quantum-border p-3">
                <p className="text-xs text-quantum-fg">A transferência pode já ter sido registrada. Se sair, confira Movimentações antes de registrar outra.</p>
                <button ref={leaveCancelRef} type="button" onClick={keepReviewing} className="block min-h-11 text-sm font-semibold text-quantum-fg">
                  Continuar conferindo
                </button>
                <button type="button" onClick={onClose} className="block min-h-11 text-sm text-quantum-fgMuted">
                  Sair e conferir em Movimentações
                </button>
              </div>
            )}
            {error && (
              <div role="alert" className="flex items-start gap-2 p-3 bg-red-500/10 border border-red-500/20 rounded-xl">
                <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
                <p className="text-xs text-red-300">{error}</p>
              </div>
            )}

            <button
              type="submit"
              ref={submitRef}
              disabled={(!canSubmit && !retry) || isSubmitting || saved}
              className="w-full flex items-center justify-center gap-2 py-3 rounded-xl text-sm font-semibold transition-colors duration-200 bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] disabled:opacity-50 disabled:cursor-not-allowed"
            >
              {saved ? (
                <><CheckCircle className="w-4 h-4" />Transferência registrada!</>
              ) : isSubmitting ? (
                'Registrando...'
              ) : retry ? (
                'Confirmar mesma transferência'
              ) : (
                <><Save className="w-4 h-4" />Registrar transferência</>
              )}
            </button>
          </form>
        </motion.div>
      </motion.div>
    </AnimatePresence>
  );
}
