// src/features/transactions/CreditCardManager.tsx
import React, { useState, useRef, useEffect, useId, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard, Plus, Trash2, Edit2, CheckCircle,
  AlertTriangle, ShieldAlert, Banknote, X, Save, Receipt,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { FinanceWorkspaceHeader } from './components/FinanceWorkspaceHeader';
import { useCreditCards } from '../../hooks/useCreditCards';
import { cardsWithUnconfirmedInvoicePayments } from '../../lib/cardProjection';
import { todayLocalISO } from '../../shared/lib/txDate';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { formatCurrency, formatPercent } from '../../utils/formatters';
import { formatBRL } from '../../shared/types/money';
import type { CreditCard as CreditCardType, CreditCardWithMetrics, Transaction, Account } from '../../shared/types/transaction';
import type { Centavos, MoneyInput } from '../../shared/types/money';
import { ModuleEmpty, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import CardStatementPanel from './cards/CardStatementPanel';

// ─── Types ────────────────────────────────────────────────────────────────────
interface Props {
  uid:           string;
  transactions?: Transaction[];
  accounts?:     Account[];
  historyCoverage: 'loading' | 'unavailable' | 'filtered' | 'partial' | 'complete';
  historyLoadingMore?: boolean;
  onLoadMoreHistory?: () => Promise<void>;
}

interface CardFormData {
  name:       string;
  limit:      number | string;
  closingDay: number;
  dueDay:     number;
  color:      string;
  active:     boolean;
}

type CreditCardFormPayload = Omit<CreditCardType, 'id' | 'limit'> & {
  limit: MoneyInput;
};

// ─── Helpers ──────────────────────────────────────────────────────────────────
const COMPETENCIA_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Formata competência 'YYYY-MM' para rótulo curto pt-BR (ex.: 'abr/2025'). */
function formatCompetencia(competencia: string): string {
  const [year, month] = competencia.split('-').map(Number);
  const idx = (month ?? 1) - 1;
  return `${COMPETENCIA_MESES[idx] ?? '???'}/${year ?? ''}`;
}

// ─── CardVisual ───────────────────────────────────────────────────────────────
function CardVisual({ card, limitNeedsReview, invoicesReady }: {
  card: CreditCardWithMetrics;
  limitNeedsReview: boolean;
  invoicesReady: boolean;
}) {
  const { metrics } = card;
  const color = card.color ?? '#00E68A';

  const alertColors = {
    safe:     { bar: color,     text: 'text-emerald-400' },
    warning:  { bar: '#FFB800', text: 'text-yellow-400'  },
    critical: { bar: '#FF4757', text: 'text-red-400'     },
  } as const;
  const ac = alertColors[metrics.alertLevel] ?? alertColors.safe;

  return (
    <div
      // Fundo sempre escuro: `dark` mantém os tons de texto claros também no tema claro.
      className="dark relative w-full rounded-2xl p-4 sm:p-5 overflow-hidden select-none"
      style={{
        background:  `linear-gradient(135deg, rgba(19,26,42,0.95) 0%, rgba(10,14,23,0.99) 100%)`,
        border:      `1px solid ${color}30`,
        boxShadow:   `0 8px 32px rgba(0,0,0,0.4), 0 0 20px ${color}15, inset 0 1px 0 rgba(255,255,255,0.05)`,
      }}
    >
      <div className="absolute inset-0 pointer-events-none overflow-hidden">
        <div className="hidden absolute -top-8 -right-8 w-40 h-40 rounded-full blur-3xl opacity-20" style={{ background: color }} />
        <div className="hidden absolute -bottom-8 -left-8 w-32 h-32 rounded-full blur-3xl opacity-10" style={{ background: color }} />
        <svg className="absolute inset-0 w-full h-full opacity-5" viewBox="0 0 400 252">
          <path d="M0 100 Q200 50 400 100" stroke="white" strokeWidth="1" fill="none" />
          <path d="M0 150 Q200 100 400 150" stroke="white" strokeWidth="0.5" fill="none" />
        </svg>
      </div>

      <div className="relative z-10 flex min-w-0 flex-col gap-3">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[11px] font-medium text-slate-300">
              Quantum Finance
            </p>
            <p className="break-words text-base font-semibold text-white mt-0.5">{card.name}</p>
          </div>
          <div className="p-2 rounded-xl" style={{ background: `${color}20`, border: `1px solid ${color}30` }}>
            <CreditCard className="w-5 h-5" style={{ color }} />
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="w-9 h-7 rounded-md border-2 opacity-60" style={{ borderColor: `${color}60`, background: `${color}15` }} />
          <div className="h-0.5 w-12 opacity-20" style={{ background: color }} />
          <div className="h-0.5 w-8 opacity-10"  style={{ background: color }} />
        </div>

        <div>
          {invoicesReady && (
            <>
              <div className="flex justify-between text-xs mb-1.5">
                <span className="text-slate-300">Uso da fatura atual</span>
                <span className={`font-semibold font-mono ${ac.text}`}>{formatPercent(metrics.compromisso, 1)}</span>
              </div>
              <div className="w-full h-1.5 rounded-full overflow-hidden mb-3" style={{ background: 'rgba(255,255,255,0.08)' }}>
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${metrics.compromisso}%` }}
                  transition={{ duration: 1, ease: 'easeOut' }}
                  className="h-full rounded-full"
                  style={{ background: ac.bar }}
                />
              </div>
            </>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <p className="text-[11px] text-slate-300 mb-0.5">Limite estimado</p>
              <p className="break-words text-sm font-semibold font-mono text-white">
                {!invoicesReady || limitNeedsReview ? 'Não confirmado' : formatCurrency(fromCentavos(metrics.effectiveAvailableCents))}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[11px] text-slate-300 mb-0.5">Limite Total</p>
              <p className="break-words text-sm font-semibold font-mono text-white">
                {formatCurrency(fromCentavos(metrics.limitCents))}
              </p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── PayInvoiceModal ──────────────────────────────────────────────────────────
interface PayInvoiceModalProps {
  card:        CreditCardWithMetrics;
  /** Fatura já escolhida (YYYY-MM), quando o pagamento parte da tela de faturas. */
  initialMonth?: string;
  accounts:    Account[];
  onClose:     () => void;
  onPay:       (cardId: string, amountCents: Centavos, fromAccountId: string, invoiceMonth: string) => Promise<void>;
}

function PayInvoiceModal({ card, initialMonth, accounts, onClose, onPay }: PayInvoiceModalProps) {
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
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            {isSubmitting ? 'Registrando...' : <><Save className="w-4 h-4" />Confirmar pagamento</>}
          </button>
        </form>
      </motion.div>
    </motion.div>
  );
}

/** "2026-12-15" → "15/12" (sem Date, sem fuso). */
function formatDataFatura(iso: string): string {
  return `${formatDiaMes(iso)}/${iso.slice(0, 4)}`;
}

function formatDiaMes(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}

// ─── CardForm ─────────────────────────────────────────────────────────────────
const CARD_COLORS = [
  ['#00E68A', 'Verde'], ['#A855F7', 'Roxo'], ['#06B6D4', 'Ciano'], ['#FFB800', 'Amarelo'],
  ['#FF4757', 'Vermelho'], ['#3B82F6', 'Azul'], ['#F43F5E', 'Rosa'],
] as const;

interface CardFormProps {
  initial?: CreditCardWithMetrics | null;
  onSave:   (data: CreditCardFormPayload) => void;
  onCancel: () => void;
}
function CardForm({ initial, onSave, onCancel }: CardFormProps) {
  const fieldId = useId();
  const [form, setForm] = useState<CardFormData>({
    name:       initial?.name       ?? '',
    limit:      initial ? fromCentavos(initial.limit) : '',
    closingDay: initial?.closingDay ?? 1,
    dueDay:     initial?.dueDay     ?? 10,
    color:      initial?.color      ?? '#00E68A',
    active:     initial?.active     !== false,
  });

  const set = <K extends keyof CardFormData>(k: K, v: CardFormData[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.limit) {
      toast.error('Preencha nome e limite.');
      return;
    }
    onSave({ ...form, name: form.name.trim(), limit: String(form.limit).trim() });
  };

  return (
    <motion.form
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      onSubmit={handleSubmit}
      className="space-y-4"
    >
      <div>
        <label htmlFor={`${fieldId}-name`} className="text-xs text-quantum-fgMuted mb-1.5 block">Nome do Cartão</label>
        <input
          id={`${fieldId}-name`}
          className="input-quantum"
          placeholder="Ex: Nubank Platinum"
          value={form.name}
          onChange={e => set('name', e.target.value)}
          required
        />
      </div>
      <div>
        <label htmlFor={`${fieldId}-limit`} className="text-xs text-quantum-fgMuted mb-1.5 block">Limite (R$)</label>
        <input
          id={`${fieldId}-limit`}
          className="input-quantum"
          type="number"
          placeholder="5000.00"
          value={form.limit}
          onChange={e => set('limit', e.target.value)}
          required min="1" step="0.01"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${fieldId}-closing`} className="text-xs text-quantum-fgMuted mb-1.5 block">Dia de Fecho</label>
          <input
            id={`${fieldId}-closing`}
            className="input-quantum"
            type="number" min="1" max="31"
            value={form.closingDay}
            onChange={e => set('closingDay', Number(e.target.value))}
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-due`} className="text-xs text-quantum-fgMuted mb-1.5 block">Dia de Vencimento</label>
          <input
            id={`${fieldId}-due`}
            className="input-quantum"
            type="number" min="1" max="31"
            value={form.dueDay}
            onChange={e => set('dueDay', Number(e.target.value))}
          />
        </div>
      </div>
      <div>
        <span className="text-xs text-quantum-fgMuted mb-2 block">Cor do Cartão</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Cor do cartão">
          {CARD_COLORS.map(([c, label]) => (
            <button
              key={c}
              type="button"
              aria-label={label}
              aria-pressed={form.color === c}
              onClick={() => set('color', c)}
              className="h-11 w-11 rounded-lg border-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quantum-accent"
              style={{
                background:  c,
                borderColor: form.color === c ? 'white' : 'transparent',
                boxShadow:   form.color === c ? `0 0 12px ${c}80` : 'none',
              }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pt-2">
        <button type="button" onClick={onCancel} className="flex-1 py-2.5 bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted rounded-xl text-sm font-semibold hover:text-quantum-fg transition-colors">
          Cancelar
        </button>
        <button type="submit" className={`flex-1 ${modulePrimaryButton}`}>
          {initial ? 'Salvar Alterações' : 'Adicionar Cartão'}
        </button>
      </div>
    </motion.form>
  );
}

// ─── Componente Principal ─────────────────────────────────────────────────────
export default function CreditCardManager({
  uid, transactions, accounts, historyCoverage, historyLoadingMore = false, onLoadMoreHistory,
}: Props) {
  const { cards, loading, readyForEstimates, addCard, updateCard, removeCard, payInvoice } =
    useCreditCards(uid, transactions ?? []);
  const [showForm,    setShowForm]    = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardWithMetrics | null>(null);
  const [deletingId,  setDeletingId]  = useState<string | null>(null);
  const [payingCardId, setPayingCardId] = useState<string | null>(null);
  const [payingMonth, setPayingMonth] = useState<string | undefined>(undefined);
  const [statementCardId, setStatementCardId] = useState<string | null>(null);
  const invoicesReady = !loading && readyForEstimates && historyCoverage === 'complete';
  const todayISO = todayLocalISO();
  const cardsWithUnconfirmedPayment = useMemo(
    () => invoicesReady ? cardsWithUnconfirmedInvoicePayments(transactions ?? [], todayISO) : new Set<string>(),
    [invoicesReady, todayISO, transactions],
  );
  const payingCardBlocked = payingCardId !== null && cardsWithUnconfirmedPayment.has(payingCardId);
  const payingCard = invoicesReady && !payingCardBlocked ? cards.find(card => card.id === payingCardId) : undefined;

  useEffect(() => {
    if (!invoicesReady || payingCardBlocked) setPayingCardId(null);
  }, [invoicesReady, payingCardBlocked]);
  const statementCard = invoicesReady && statementCardId !== null && !cardsWithUnconfirmedPayment.has(statementCardId)
    ? cards.find(card => card.id === statementCardId)
    : undefined;

  const historyNotice = !readyForEstimates ? 'Cartões indisponíveis. Não foi possível confirmar a lista.'
    : historyCoverage === 'loading' ? 'Carregando lançamentos para calcular faturas e limites.'
      : historyCoverage === 'unavailable' ? 'Histórico indisponível. Faturas, limites estimados e registro de pagamento estão pausados.'
        : historyCoverage === 'filtered' ? 'Remova o filtro em Movimentações para conferir as faturas e registrar pagamentos.'
          : 'Ainda faltam lançamentos. Carregue o restante para conferir as faturas e registrar pagamentos.';
  const cardsToDisplay = cards.map(card => ({
    card,
    paymentNeedsReview: cardsWithUnconfirmedPayment.has(card.id),
    openDueDate: card.metrics.invoicePaymentOptions.find(option => option.status === 'open')?.dueDateISO,
    // O limite estimado não inclui todos os saldos de ciclos fechados.
    balanceToReview: card.metrics.invoicePaymentOptions
      .filter(option => option.status === 'past-due-date' || (option.status === 'closed' && !option.dueDateISO))
      .reduce((sum, option) => sum + option.netCents, 0) as Centavos,
  }));

  const handleSave = async (data: CreditCardFormPayload) => {
    try {
      if (editingCard) {
        await updateCard(editingCard.id, data);
        toast.success('Cartão atualizado!');
      } else {
        await addCard(data);
        toast.success('Cartão adicionado!');
      }
      setShowForm(false);
      setEditingCard(null);
    } catch (err) {
      logSanitizedFirebaseError(editingCard ? 'credit_card_update' : 'credit_card_create', err);
      toast.error('Erro ao salvar cartão.');
    }
  };

  const handleDelete = async (id: string) => {
    try {
      await removeCard(id);
      toast.success('Cartão removido.');
    } catch {
      toast.error('Erro ao remover cartão.');
    } finally {
      setDeletingId(null);
    }
  };

  const alertIcon = (level: 'safe' | 'warning' | 'critical') => {
    if (level === 'critical') return <ShieldAlert  className="w-4 h-4 text-quantum-red" />;
    if (level === 'warning')  return <AlertTriangle className="w-4 h-4 text-quantum-gold" />;
    return <CheckCircle className="w-4 h-4 text-quantum-accent" />;
  };

  return (
    <div className="space-y-6">
      <FinanceWorkspaceHeader
        title="Cartões de Crédito"
        icon={CreditCard}
        description="Acompanhe as faturas pelos seus lançamentos. O emissor confirma o limite disponível."
        action={(
          <button
            type="button"
            onClick={() => { setEditingCard(null); setShowForm(true); }}
            className={`${modulePrimaryButton} min-h-11 w-full sm:w-auto`}
          >
            <Plus aria-hidden="true" className="h-4 w-4" /> Novo Cartão
          </button>
        )}
      />

      <AnimatePresence>
        {(showForm || editingCard) && (
          <motion.div
            key="card-form"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={`${moduleCard} p-5`}
          >
            <h3 className="text-sm font-semibold text-quantum-fg mb-4">
              {editingCard ? 'Editar Cartão' : 'Adicionar Novo Cartão'}
            </h3>
            <CardForm
              initial={editingCard}
              onSave={data => void handleSave(data)}
              onCancel={() => { setShowForm(false); setEditingCard(null); }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!loading && !invoicesReady && (cards.length > 0 || !readyForEstimates) && (
        <div className={`${moduleCard} flex flex-wrap items-center gap-3 p-4`}>
          <p role="status" className="text-sm text-quantum-fgMuted">{historyNotice}</p>
          {readyForEstimates && historyCoverage === 'partial' && onLoadMoreHistory && (
            <button type="button" className={moduleSecondaryButton} disabled={historyLoadingMore}
              onClick={() => void onLoadMoreHistory()}>
              {historyLoadingMore ? 'Carregando lançamentos…' : 'Carregar mais lançamentos'}
            </button>
          )}
        </div>
      )}

      {loading ? (
        <div role="status" className="flex items-center justify-center py-12 text-quantum-fgMuted">
          <div aria-hidden="true" className="w-6 h-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
          <span className="sr-only">Carregando cartões…</span>
        </div>
      ) : cards.length === 0 ? readyForEstimates && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <ModuleEmpty icon={CreditCard} message="Sem cartões registrados. Adicione o primeiro cartão." />
        </motion.div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-6">
          <AnimatePresence>
            {cardsToDisplay.map(({ card, balanceToReview, openDueDate, paymentNeedsReview }, i) => (
              <motion.div
                key={card.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ delay: i * 0.07 }}
                className="min-w-0 space-y-3"
              >
                <CardVisual card={card} limitNeedsReview={balanceToReview > 0} invoicesReady={invoicesReady && !paymentNeedsReview} />

                <div className={`${moduleCard} p-4 space-y-3`}>
                  {paymentNeedsReview && (
                    <p role="status" className="text-xs text-quantum-fgMuted">
                      Pagamento agendado ou com data inválida. Confira a data em Movimentações antes de consultar a fatura, estimar o limite ou registrar outro pagamento.
                    </p>
                  )}
                  {invoicesReady && !paymentNeedsReview && (
                    <>
                      <div className="flex items-center justify-between">
                        <div className="flex items-center gap-2">
                          {alertIcon(balanceToReview > 0 ? 'warning' : card.metrics.alertLevel)}
                          <span className="text-xs font-semibold text-quantum-fg">
                            {balanceToReview > 0 ? 'Limite a conferir'
                              : card.metrics.alertLevel === 'critical' ? 'Uso muito alto'
                                : card.metrics.alertLevel === 'warning' ? 'Uso alto'
                                  : 'Uso calculado'}
                          </span>
                        </div>
                        {openDueDate && (
                          <span className="text-xs text-quantum-fgMuted">Fatura aberta · vence {formatDiaMes(openDueDate)}</span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-center sm:grid-cols-3">
                        <div className="bg-quantum-bgSecondary rounded-xl p-2.5">
                          <p className="text-[11px] text-quantum-fgMuted mb-1">Fatura atual</p>
                          <p className="break-words text-xs font-semibold text-quantum-fg font-mono">{formatCurrency(fromCentavos(card.metrics.faturaCents))}</p>
                        </div>
                        <div className="bg-quantum-bgSecondary rounded-xl p-2.5">
                          <p className="text-[11px] text-quantum-fgMuted mb-1">Limite estimado</p>
                          <p className="break-words text-xs font-semibold text-quantum-fg font-mono">{balanceToReview > 0 ? 'Não confirmado' : formatCurrency(fromCentavos(card.metrics.effectiveAvailableCents))}</p>
                        </div>
                        <div className="bg-quantum-bgSecondary rounded-xl p-2.5">
                          <p className="text-[11px] text-quantum-fgMuted mb-1">Fechamento</p>
                          <p className="text-xs font-semibold text-quantum-fg">Dia {card.closingDay}</p>
                        </div>
                      </div>

                      {balanceToReview > 0 && (
                        <div className="rounded-xl border border-quantum-border bg-quantum-bgSecondary p-2.5 text-xs">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <span>Saldo a conferir em faturas fechadas</span>
                            <span className="font-mono font-semibold">{formatCurrency(fromCentavos(balanceToReview))}</span>
                          </div>
                          <p className="mt-1 text-quantum-fgMuted">Saldo pelos lançamentos do Quantum. Confira a fatura e o limite no emissor.</p>
                        </div>
                      )}

                      {(card.metrics.closedInvoiceCents ?? 0) > 0 && card.metrics.closedDueDateISO && (
                        <div className="flex items-center justify-between bg-red-500/10 border border-red-500/20 rounded-xl p-2.5" data-testid="fatura-fechada">
                          <span className="text-[11px] text-quantum-fg">Fatura fechada · vence {formatDiaMes(card.metrics.closedDueDateISO)}</span>
                          <span className="break-words text-xs font-semibold text-quantum-fg font-mono">{formatCurrency(fromCentavos(card.metrics.closedInvoiceCents ?? 0))}</span>
                        </div>
                      )}

                      {card.metrics.futureInvoices.length > 0 && (
                        <div className="bg-quantum-bgSecondary/60 rounded-xl p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-quantum-fgMuted">Comprometido futuro</span>
                            <span className="text-xs font-semibold text-quantum-gold font-mono">{formatCurrency(fromCentavos(card.metrics.committedFutureCents))}</span>
                          </div>
                          <div className="space-y-1">
                            {card.metrics.futureInvoices.slice(0, 6).map(inv => (
                              <div key={inv.competencia} className="flex items-center justify-between text-[11px]">
                                <span className="text-quantum-fgMuted">{formatCompetencia(inv.competencia)}</span>
                                <span className="text-quantum-fg font-mono">{formatCurrency(fromCentavos(inv.netCents))}</span>
                              </div>
                            ))}
                            {card.metrics.futureInvoices.length > 6 && (
                              <p className="text-[11px] text-quantum-fgMuted text-center pt-0.5">+{card.metrics.futureInvoices.length - 6} meses</p>
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  <div className="flex flex-wrap gap-2">
                    {invoicesReady && !paymentNeedsReview && (
                      <button
                        type="button"
                        onClick={() => setStatementCardId(id => id === card.id ? null : card.id)}
                        aria-pressed={statementCardId === card.id}
                        className="flex min-h-11 flex-1 basis-auto items-center justify-center gap-1.5 px-2 py-2 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-xs text-quantum-fg hover:border-quantum-accent/30 transition-colors"
                      >
                        <Receipt className="w-3.5 h-3.5" aria-hidden="true" /> Ver faturas
                      </button>
                    )}
                    {invoicesReady && !paymentNeedsReview && card.metrics.invoicePaymentOptions.length > 0 && (
                      <button
                        onClick={() => { setPayingMonth(undefined); setPayingCardId(card.id); }}
                        className="flex min-h-11 flex-1 basis-auto items-center justify-center gap-1.5 px-2 py-2 bg-blue-500/10 border border-blue-500/20 rounded-xl text-xs text-blue-400 hover:text-blue-300 hover:border-blue-400/40 transition-colors"
                      >
                        <Banknote className="w-3.5 h-3.5" /> Pagar fatura
                      </button>
                    )}
                    <button
                      onClick={() => { setEditingCard(card); setShowForm(false); }}
                      className="flex min-h-11 flex-1 basis-auto items-center justify-center gap-1.5 px-2 py-2 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-xs text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/30 transition-colors"
                    >
                      <Edit2 className="w-3.5 h-3.5" /> Editar
                    </button>

                    {deletingId === card.id ? (
                      <div role="group" aria-label={`Excluir cartão ${card.name}?`} className="flex min-w-0 basis-full flex-wrap gap-2">
                        <p className="basis-full break-words text-xs text-quantum-fg">Excluir o cartão {card.name}?</p>
                        <button type="button" onClick={() => setDeletingId(null)} className="min-h-11 flex-1 rounded-xl border border-quantum-border bg-quantum-bgSecondary px-2 text-xs text-quantum-fgMuted hover:text-quantum-fg">Cancelar</button>
                        <button type="button" onClick={() => void handleDelete(card.id)} className="min-h-11 flex-1 rounded-xl border border-red-500/40 bg-quantum-redDim px-2 text-xs font-semibold text-quantum-fg hover:bg-quantum-red/20">Excluir cartão</button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setDeletingId(card.id)}
                        aria-label={`Excluir cartão ${card.name}`}
                        className="flex min-h-11 basis-full items-center justify-center gap-1.5 rounded-xl border border-quantum-border bg-quantum-bgSecondary px-3 py-2 text-xs text-quantum-fgMuted transition-colors hover:border-red-500/40 hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent sm:basis-auto"
                      >
                        <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Excluir
                      </button>
                    )}
                  </div>
                </div>
              </motion.div>
            ))}
          </AnimatePresence>
        </div>
      )}

      {statementCard && (
        <CardStatementPanel
          key={statementCard.id}
          card={statementCard}
          transactions={transactions ?? []}
          todayISO={todayISO}
          onClose={() => setStatementCardId(null)}
          onPay={competencia => { setPayingMonth(competencia); setPayingCardId(statementCard.id); }}
        />
      )}

      {invoicesReady && !payingCardBlocked && (
        <AnimatePresence>
          {payingCard && (
            <PayInvoiceModal
              key={payingCard.id}
              card={payingCard}
              {...(payingMonth ? { initialMonth: payingMonth } : {})}
              accounts={accounts ?? []}
              onClose={() => setPayingCardId(null)}
              onPay={payInvoice}
            />
          )}
        </AnimatePresence>
      )}
    </div>
  );
}
