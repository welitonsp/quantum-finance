// src/features/transactions/CreditCardManager.tsx
import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard,
  Plus,
  Trash2,
  Edit2,
  Banknote,
  Receipt,
  ChartPie,
  LayoutDashboard,
  MessageSquareText,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { FinanceWorkspaceHeader } from './components/FinanceWorkspaceHeader';
import { useCreditCards } from '../../hooks/useCreditCards';
import { useBudgets } from '../../hooks/useBudgets';
import { cardsWithUnconfirmedInvoicePayments } from '../../lib/cardProjection';
import { todayLocalISO } from '../../shared/lib/txDate';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { formatBRL } from '../../shared/types/money';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import type { CreditCardWithMetrics, Transaction, Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { ModuleEmpty, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { TopTabs } from '../../shared/components/ui/TopTabs';
import CardDashboard, { CardFace, cardOwedCents } from './cards/CardDashboard';
import CardSpendingPanel from './cards/CardSpendingPanel';
import type { CategoryChange } from './cards/ChangeCategorySheet';
import { CardForm, type CreditCardFormPayload } from './cards/CardForm';
import { PayInvoiceModal } from './cards/PayInvoiceModal';
import CardStatementPanel from './cards/CardStatementPanel';
import { PasteSmsSheet } from '../cardSms/PasteSmsSheet';
import { smsMissingFromInvoice } from '../../lib/cardSms';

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

// ─── Componente Principal ─────────────────────────────────────────────────────
export default function CreditCardManager({
  uid, transactions, accounts, historyCoverage, historyLoadingMore = false, onLoadMoreHistory, categories = [], onChangeCategory,
}: Props) {
  const { cards, loading, readyForEstimates, addCard, updateCard, removeCard, payInvoice, linkInvoicePayment, unlinkInvoicePayment } =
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
  const [shownCardId, setShownCardId] = useState<string | null>(null);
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
  const shownCard = cards.find(card => card.id === shownCardId) ?? cards[0];
  const openSpending = (id: string) => { setShownCardId(id); setTab('gastos'); };

  const historyNotice = !readyForEstimates ? 'Cartões indisponíveis. Não foi possível confirmar a lista.'
    : historyCoverage === 'loading' ? 'Carregando lançamentos para calcular faturas e limites.'
      : historyCoverage === 'unavailable' ? 'Histórico indisponível. Faturas, limites estimados e registro de pagamento estão pausados.'
        : historyCoverage === 'filtered' ? 'Remova o filtro em Movimentações para conferir as faturas e registrar pagamentos.'
          : 'Ainda faltam lançamentos. Carregue o restante para conferir as faturas e registrar pagamentos.';
  // O limite estimado não inclui os saldos de faturas já vencidas.
  const balanceToReview = (shownCard?.metrics.invoicePaymentOptions ?? [])
    .filter(option => option.status === 'past-due-date' || (option.status === 'closed' && !option.dueDateISO))
    .reduce((sum, option) => sum + option.netCents, 0);
  const paymentNeedsReview = shownCard !== undefined && cardsWithUnconfirmedPayment.has(shownCard.id);
  const dashboardReady = invoicesReady && shownCard !== undefined && !paymentNeedsReview;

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

  const cardPicker = (label: string) => (
    <div role="group" aria-label={label} className="flex gap-2 overflow-x-auto pb-1">
      {cards.map(card => (
        <button
          key={card.id}
          type="button"
          aria-pressed={card.id === shownCard?.id}
          onClick={() => { setShownCardId(card.id); setStatementCardId(null); setDeletingId(null); }}
          className={`min-h-11 shrink-0 rounded-xl border px-4 text-sm font-semibold transition-colors ${
            card.id === shownCard?.id ? 'border-quantum-accent bg-quantum-accentDim text-quantum-fg' : 'border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {card.name}
        </button>
      ))}
    </div>
  );

  const quietButton = 'inline-flex min-h-11 items-center justify-center gap-1.5 px-2 text-xs font-medium text-quantum-fgMuted transition-colors hover:text-quantum-fg';
  const dashboardFace = shownCard && (
    <CardFace card={shownCard} ready={dashboardReady} limitUnconfirmed={balanceToReview > 0}>
      {paymentNeedsReview && (
        <p role="status" className="text-xs text-quantum-fgMuted">
          Pagamento agendado ou com data inválida. Confira a data em Movimentações antes de consultar a fatura, estimar o limite ou registrar outro pagamento.
        </p>
      )}
      <div className="mt-auto flex flex-wrap gap-2">
        {dashboardReady && shownCard.metrics.invoicePaymentOptions.length > 0 && (
          <button type="button" onClick={() => { setPayingMonth(undefined); setPayingCardId(shownCard.id); }} className={`${modulePrimaryButton} min-h-11 flex-1`}>
            <Banknote className="h-4 w-4" aria-hidden="true" /> Pagar fatura
          </button>
        )}
        {dashboardReady && (
          <button type="button" aria-pressed={statementCardId === shownCard.id} onClick={() => setStatementCardId(id => (id === shownCard.id ? null : shownCard.id))}
            className={`${moduleSecondaryButton} min-h-11 flex-1`}>
            <Receipt className="h-4 w-4" aria-hidden="true" /> Ver faturas
          </button>
        )}
        {deletingId === shownCard.id ? (
          <div role="group" aria-label={`Excluir cartão ${shownCard.name}?`} className="flex min-w-0 basis-full flex-wrap gap-2">
            <p className="basis-full break-words text-xs text-quantum-fg">Excluir o cartão {shownCard.name}?</p>
            <button type="button" onClick={() => setDeletingId(null)} className="min-h-11 flex-1 rounded-xl border border-quantum-border bg-quantum-bgSecondary px-2 text-xs text-quantum-fgMuted hover:text-quantum-fg">Cancelar</button>
            <button type="button" onClick={() => void handleDelete(shownCard.id)} className="min-h-11 flex-1 rounded-xl border border-red-500/40 bg-quantum-redDim px-2 text-xs font-semibold text-quantum-fg hover:bg-quantum-red/20">Excluir cartão</button>
          </div>
        ) : (
          <div className="flex basis-full justify-center gap-2">
            <button type="button" onClick={() => { setEditingCard(shownCard); setShowForm(false); }} className={quietButton}>
              <Edit2 aria-hidden="true" className="h-3.5 w-3.5" /> Editar
            </button>
            <button type="button" onClick={() => setDeletingId(shownCard.id)} aria-label={`Excluir cartão ${shownCard.name}`} className={quietButton}>
              <Trash2 aria-hidden="true" className="h-3.5 w-3.5" /> Excluir
            </button>
          </div>
        )}
      </div>
    </CardFace>
  );

  return (
    <div className="space-y-6">
      <FinanceWorkspaceHeader
        title="Cartões"
        icon={CreditCard}
        description="Acompanhe as faturas pelos seus lançamentos. O emissor confirma o limite disponível."
        action={(
          <>
            {!loading && cards.length > 0 && (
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
          tabs={[{ id: 'cartoes', label: 'Painel', icon: LayoutDashboard }, { id: 'gastos', label: 'Gastos', icon: ChartPie }]}
        />
      )}

      {!loading && tab === 'gastos' && shownCard && (
        <div role="tabpanel" id="tabpanel-gastos" aria-labelledby="tab-gastos" className="space-y-4">
          {cards.length > 1 && cardPicker('Cartão dos gastos')}
          {spendingReady && (
            <CardSpendingPanel
              key={shownCard.id}
              card={shownCard}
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
        <div role="tabpanel" id="tabpanel-cartoes" aria-labelledby="tab-cartoes" className="space-y-4">
          {cards.length > 1 && (
            <>
              {invoicesReady && cardsWithUnconfirmedPayment.size === 0 && (
                <p className="text-sm text-quantum-fgMuted">
                  Somando os {cards.length} cartões, você deve <strong className="font-semibold tabular-nums text-quantum-fg">{formatBRL(cards.reduce((sum, c) => sum + cardOwedCents(c), 0) as Centavos)}</strong>.
                </p>
              )}
              {cardPicker('Cartão do painel')}
            </>
          )}
          {dashboardFace && (dashboardReady ? (
            <CardDashboard
              key={shownCard!.id}
              card={shownCard!}
              transactions={transactions ?? []}
              todayISO={todayISO}
              balanceToReviewCents={balanceToReview}
              face={dashboardFace}
              onOpenSpending={() => openSpending(shownCard!.id)}
            />
          ) : dashboardFace)}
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
          onUnlinkPayment={async payment => {
            try {
              await unlinkInvoicePayment(payment);
              toast.success('Pagamento tirado da fatura. Ele volta a contar como saída da conta.');
            } catch (err) {
              logSanitizedFirebaseError('transaction_update', err);
              toast.error('Não foi possível tirar o pagamento da fatura. Tente de novo.');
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
