// src/features/transactions/CreditCardManager.tsx
import React, { useState, useRef, useEffect, useId, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard, Plus, Trash2, Edit2, CheckCircle,
  AlertTriangle, ShieldAlert, Banknote, X, Save, Receipt, ChartPie, MessageSquareText,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { FinanceWorkspaceHeader } from './components/FinanceWorkspaceHeader';
import { useCreditCards } from '../../hooks/useCreditCards';
import { useBudgets } from '../../hooks/useBudgets';
import { cardsWithUnconfirmedInvoicePayments } from '../../lib/cardProjection';
import { todayLocalISO } from '../../shared/lib/txDate';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { formatCurrency, formatPercent } from '../../utils/formatters';
import { formatBRL } from '../../shared/types/money';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import type { CreditCard as CreditCardType, CreditCardWithMetrics, Transaction, Account } from '../../shared/types/transaction';
import type { Centavos, MoneyInput } from '../../shared/types/money';
import { ModuleEmpty, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { TopTabs } from '../../shared/components/ui/TopTabs';
import CardSpendingPreview from './cards/CardSpendingPreview';
import CardSpendingPanel from './cards/CardSpendingPanel';
import type { CategoryChange } from './cards/ChangeCategorySheet';
import CardStatementPanel from './cards/CardStatementPanel';
import { PasteSmsSheet } from '../cardSms/PasteSmsSheet';
import { smsMissingFromInvoice } from '../../lib/cardSms';
import { DATA_BACKEND } from '../../shared/config/backend';

// ─── Types ────────────────────────────────────────────────────────────────────
interface Props {
  uid:           string;
  transactions?: Transaction[];
  accounts?:     Account[];
  historyCoverage: 'loading' | 'unavailable' | 'filtered' | 'partial' | 'complete';
  historyLoadingMore?: boolean;
  onLoadMoreHistory?: () => Promise<void>;
  /** Categorias de despesa para a troca na aba Gastos. */
  categories?: readonly string[];
  onChangeCategory?: (change: CategoryChange) => Promise<void>;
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

const USE_BAR = { safe: 'var(--q-accent)', warning: '#FFB800', critical: '#FF4757' } as const;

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
            className="w-full flex items-center justify-center gap-2 py-2.5 rounded-xl text-sm font-semibold bg-quantum-accent hover:bg-quantum-accent/90 text-[var(--q-on-accent)] disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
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
  uid, transactions, accounts, historyCoverage, historyLoadingMore = false, onLoadMoreHistory, categories = [], onChangeCategory,
}: Props) {
  const { cards, loading, readyForEstimates, addCard, updateCard, removeCard, payInvoice, linkInvoicePayment } =
    useCreditCards(uid, transactions ?? []);
  const { budgets, addBudget } = useBudgets(uid, transactions ?? [], { historyComplete: historyCoverage === 'complete' });
  const [pastingSms,  setPastingSms]  = useState(false);
  const [showForm,    setShowForm]    = useState(false);
  const [editingCard, setEditingCard] = useState<CreditCardWithMetrics | null>(null);
  const [deletingId,  setDeletingId]  = useState<string | null>(null);
  const [payingCardId, setPayingCardId] = useState<string | null>(null);
  const [payingMonth, setPayingMonth] = useState<string | undefined>(undefined);
  const [statementCardId, setStatementCardId] = useState<string | null>(null);
  const [tab, setTab] = useState<'cartoes' | 'gastos'>('cartoes');
  const [spendingCardId, setSpendingCardId] = useState<string | null>(null);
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

  // Os gastos dependem só do histórico completo: a releitura dos cartões, que pausa
  // limites e pagamento, não fecha a categoria que a pessoa abriu.
  const spendingReady = !loading && historyCoverage === 'complete';
  const smsAlone = useMemo(() => smsMissingFromInvoice(transactions ?? [], cards), [transactions, cards]);
  const spendingCard = cards.find(card => card.id === spendingCardId) ?? cards[0];
  const openSpending = (id: string) => { setSpendingCardId(id); setTab('gastos'); };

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
        title="Cartões"
        icon={CreditCard}
        description="Acompanhe as faturas pelos seus lançamentos. O emissor confirma o limite disponível."
        action={(
          <>
            {DATA_BACKEND === 'supabase' && !loading && cards.length > 0 && (
              <button type="button" onClick={() => setPastingSms(true)} className={`${modulePrimaryButton} min-h-11 flex-1 sm:flex-none`}>
                <MessageSquareText aria-hidden="true" className="h-4 w-4" /> Colar SMS
              </button>
            )}
            <button
              type="button"
              onClick={() => { setEditingCard(null); setShowForm(true); }}
              className={`${cards.length > 0 ? moduleSecondaryButton : modulePrimaryButton} min-h-11 flex-1 sm:flex-none`}
            >
              <Plus aria-hidden="true" className="h-4 w-4" /> Novo Cartão
            </button>
          </>
        )}
      />

      {pastingSms && <PasteSmsSheet uid={uid} cards={cards} transactions={transactions ?? []} onClose={() => setPastingSms(false)} />}

      {spendingReady && smsAlone.length > 0 && (
        <div role="status" className={`${moduleCard} space-y-2 p-4 text-sm text-quantum-fg`}>
          <p>
            {smsAlone.length === 1 ? 'Uma compra lançada por SMS não apareceu' : `${smsAlone.length} compras lançadas por SMS não apareceram`} na fatura já importada.
            {' '}Pode vir na próxima fatura ou ter sido cancelada. Se foi cancelada, exclua em Movimentações.
          </p>
          <ul className="text-quantum-fgMuted">
            {smsAlone.slice(0, 5).map(tx => (
              <li key={tx.id}>{tx.description}, {formatBRL(getTransactionAbsCentavos(tx))}, {tx.date.slice(0, 10).split('-').reverse().join('/')}</li>
            ))}
          </ul>
        </div>
      )}

      <AnimatePresence>
        {(showForm || editingCard) && (
          <motion.div
            key="card-form"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto' }}
            exit={{ opacity: 0, height: 0 }}
            className={`${moduleCard} p-5`}
          >
            <h2 className="text-sm font-semibold text-quantum-fg mb-4">
              {editingCard ? 'Editar Cartão' : 'Adicionar Novo Cartão'}
            </h2>
            <CardForm
              initial={editingCard}
              onSave={data => void handleSave(data)}
              onCancel={() => { setShowForm(false); setEditingCard(null); }}
            />
          </motion.div>
        )}
      </AnimatePresence>

      {!loading && !(tab === 'gastos' && cards.length > 0 ? spendingReady : invoicesReady) && (cards.length > 0 || !readyForEstimates) && (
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

      {!loading && cards.length > 0 && (
        <TopTabs
          ariaLabel="Cartões"
          activeId={tab}
          onChange={id => setTab(id as 'cartoes' | 'gastos')}
          tabs={[{ id: 'cartoes', label: 'Cartões e faturas', icon: CreditCard }, { id: 'gastos', label: 'Gastos', icon: ChartPie }]}
        />
      )}

      {!loading && tab === 'gastos' && spendingCard && (
        <div role="tabpanel" id="tabpanel-gastos" aria-labelledby="tab-gastos" className="space-y-4">
          {cards.length > 1 && (
            <div role="group" aria-label="Cartão dos gastos" className="flex gap-2 overflow-x-auto pb-1">
              {cards.map(card => (
                <button
                  key={card.id}
                  type="button"
                  aria-pressed={card.id === spendingCard.id}
                  onClick={() => setSpendingCardId(card.id)}
                  className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm font-semibold transition-colors ${
                    card.id === spendingCard.id ? 'border-quantum-accent bg-quantum-accentDim text-quantum-fg' : 'border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
                  }`}
                >
                  {card.name}
                </button>
              ))}
            </div>
          )}
          {spendingReady && (
            <CardSpendingPanel
              key={spendingCard.id}
              card={spendingCard}
              transactions={transactions ?? []}
              todayISO={todayISO}
              budgets={budgets}
              onCreateBudget={(category, targetCents) => addBudget({
                category, targetAmount: fromCentavos(targetCents), month: todayISO.slice(0, 7), period: 'monthly',
              })}
              categories={categories}
              {...(onChangeCategory ? { onChangeCategory } : {})}
            />
          )}
        </div>
      )}

      {tab === 'gastos' && !loading && cards.length > 0 ? null : loading ? (
        <div role="status" className="flex items-center justify-center py-12 text-quantum-fgMuted">
          <div aria-hidden="true" className="w-6 h-6 border-2 border-blue-500/30 border-t-blue-500 rounded-full animate-spin" />
          <span className="sr-only">Carregando cartões…</span>
        </div>
      ) : cards.length === 0 ? readyForEstimates && (
        <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
          <ModuleEmpty icon={CreditCard} message="Sem cartões registrados. Adicione o primeiro cartão." />
        </motion.div>
      ) : (
        <div className="quantum-fill-row">
          <AnimatePresence>
            {cardsToDisplay.map(({ card, balanceToReview, openDueDate, paymentNeedsReview }, i) => (
              <motion.div
                key={card.id}
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.9 }}
                transition={{ delay: i * 0.07 }}
                >
                <div className={`${moduleCard} h-full space-y-3 p-4`}>
                  {/* Cartão largo (um só cadastrado): fatura de um lado, gastos e limite do outro. */}
                  <div className="quantum-fill-row">
                  <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <CreditCard aria-hidden="true" className="h-5 w-5 shrink-0" style={{ color: card.color ?? '#00E68A' }} />
                    <h2 className="min-w-0 break-words text-base font-semibold text-quantum-fg">{card.name}</h2>
                  </div>
                  {paymentNeedsReview && (
                    <p role="status" className="text-xs text-quantum-fgMuted">
                      Pagamento agendado ou com data inválida. Confira a data em Movimentações antes de consultar a fatura, estimar o limite ou registrar outro pagamento.
                    </p>
                  )}
                  {invoicesReady && !paymentNeedsReview && (
                    <>
                      <div>
                        <p className="text-xs text-quantum-fgMuted">Fatura atual</p>
                        <p className="break-words text-3xl font-semibold tabular-nums tracking-tight text-quantum-fg">{formatCurrency(fromCentavos(card.metrics.faturaCents))}</p>
                        {openDueDate && (
                          <p className="mt-1 text-sm font-medium text-quantum-fg">Fatura aberta · vence {formatDiaMes(openDueDate)}</p>
                        )}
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
                          <span className="text-xs text-quantum-fg">Fatura fechada · vence {formatDiaMes(card.metrics.closedDueDateISO)}</span>
                          <span className="break-words text-xs font-semibold text-quantum-fg font-mono">{formatCurrency(fromCentavos(card.metrics.closedInvoiceCents ?? 0))}</span>
                        </div>
                      )}

                      {card.metrics.invoicePaymentOptions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => { setPayingMonth(undefined); setPayingCardId(card.id); }}
                          className={`${modulePrimaryButton} min-h-11 w-full`}
                        >
                          <Banknote className="h-4 w-4" aria-hidden="true" /> Pagar fatura
                        </button>
                      )}
                    </>
                  )}
                  </div>
                  {invoicesReady && !paymentNeedsReview && (
                    <div className="space-y-3">
                      <CardSpendingPreview card={card} transactions={transactions ?? []} todayISO={todayISO} onOpen={() => openSpending(card.id)} />

                      <div>
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <span className="flex items-center gap-1.5 text-quantum-fg">
                            {alertIcon(balanceToReview > 0 ? 'warning' : card.metrics.alertLevel)}
                            {balanceToReview > 0 ? 'Limite a conferir'
                              : card.metrics.alertLevel === 'critical' ? 'Uso muito alto'
                                : card.metrics.alertLevel === 'warning' ? 'Uso alto'
                                  : 'Uso do limite'}
                          </span>
                          <span className="font-semibold tabular-nums text-quantum-fg">{formatPercent(card.metrics.compromisso, 1)}</span>
                        </div>
                        <div aria-hidden="true" className="mt-1.5 h-2 overflow-hidden rounded-full bg-quantum-bgSecondary">
                          <div className="h-full rounded-full" style={{ width: `${Math.min(100, card.metrics.compromisso)}%`, background: USE_BAR[card.metrics.alertLevel] ?? USE_BAR.safe }} />
                        </div>
                      </div>

                      {card.metrics.futureInvoices.length > 0 && (
                        <div className="bg-quantum-bgSecondary/60 rounded-xl p-2.5 space-y-1.5">
                          <div className="flex items-center justify-between">
                            <span className="text-xs text-quantum-fgMuted">Comprometido futuro</span>
                            <span className="text-xs font-semibold text-quantum-gold font-mono">{formatCurrency(fromCentavos(card.metrics.committedFutureCents))}</span>
                          </div>
                          <div className="space-y-1">
                            {card.metrics.futureInvoices.slice(0, 6).map(inv => (
                              <div key={inv.competencia} className="flex items-center justify-between text-xs">
                                <span className="text-quantum-fgMuted">{formatCompetencia(inv.competencia)}</span>
                                <span className="text-quantum-fg font-mono">{formatCurrency(fromCentavos(inv.netCents))}</span>
                              </div>
                            ))}
                            {card.metrics.futureInvoices.length > 6 && (
                              <p className="text-xs text-quantum-fgMuted text-center pt-0.5">+{card.metrics.futureInvoices.length - 6} meses</p>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  </div>

                  <dl className="grid grid-cols-3 gap-2 text-xs">
                    <div className="min-w-0">
                      <dt className="text-quantum-fgMuted">Limite estimado</dt>
                      <dd className="break-words font-semibold tabular-nums text-quantum-fg">
                        {!invoicesReady || paymentNeedsReview || balanceToReview > 0 ? 'Não confirmado' : formatCurrency(fromCentavos(card.metrics.effectiveAvailableCents))}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-quantum-fgMuted">Limite total</dt>
                      <dd className="break-words font-semibold tabular-nums text-quantum-fg">{formatCurrency(fromCentavos(card.metrics.limitCents))}</dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="text-quantum-fgMuted">Fechamento</dt>
                      <dd className="font-semibold text-quantum-fg">Dia {card.closingDay}</dd>
                    </div>
                  </dl>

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
                    <button
                      onClick={() => { setEditingCard(card); setShowForm(false); }}
                      className="inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-xs font-medium text-quantum-fgMuted transition-colors hover:text-quantum-fg"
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
                        className="inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-xs font-medium text-quantum-fgMuted transition-colors hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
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

      {tab === 'cartoes' && statementCard && (
        <CardStatementPanel
          key={statementCard.id}
          card={statementCard}
          transactions={transactions ?? []}
          todayISO={todayISO}
          onClose={() => setStatementCardId(null)}
          onOpenSpending={() => openSpending(statementCard.id)}
          onPay={competencia => { setPayingMonth(competencia); setPayingCardId(statementCard.id); }}
          onLinkPayment={async (payment, competencia) => {
            try {
              await linkInvoicePayment(statementCard.id, payment, competencia);
              toast.success('Pagamento ligado à fatura.');
            } catch (err) {
              logSanitizedFirebaseError('transaction_update', err);
              toast.error('Não foi possível ligar o pagamento. Tente de novo.');
            }
          }}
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
