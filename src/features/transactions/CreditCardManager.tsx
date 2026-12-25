// src/features/transactions/CreditCardManager.tsx
import { useState, useEffect, useMemo } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  CreditCard,
  Plus,
  Trash2,
  Edit2,
  CheckCircle,
  AlertTriangle,
  ShieldAlert,
  Banknote,
  Receipt,
  ChartPie,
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
import { formatCurrency, formatPercent } from '../../utils/formatters';
import { formatBRL } from '../../shared/types/money';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import type { CreditCardWithMetrics, Transaction, Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { ModuleEmpty, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { TopTabs } from '../../shared/components/ui/TopTabs';
import CardSpendingPreview from './cards/CardSpendingPreview';
import CardSpendingPanel from './cards/CardSpendingPanel';
import type { CategoryChange } from './cards/ChangeCategorySheet';
import { CardForm, type CreditCardFormPayload } from './cards/CardForm';
import { formatCompetencia, formatDiaMes } from './cards/cardDates';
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

const USE_BAR = { safe: 'var(--q-accent)', warning: '#FFB800', critical: '#FF4757' } as const;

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
