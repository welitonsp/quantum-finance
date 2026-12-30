// src/features/transactions/cards/CardStatementPanel.tsx
// Tela do cartão: faturas por mês, com as compras, os pagamentos e a situação de cada uma.
// Só leitura: os números vêm de `buildCardStatement` (mesmas regras do limite do cartão).
import { useMemo, useState } from 'react';
import { Banknote, ChartPie, CreditCard, X } from 'lucide-react';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionAbsCentavos, isIncome } from '../../../utils/transactionUtils';
import { buildCardStatement, defaultInvoice, type CardInvoiceStatus, type CardStatementInvoice } from '../../../lib/cardStatement';
import { moduleCard } from '../../../shared/components/ui/ModuleLayout';
import { cardPeople, whoAndHow } from '../../../lib/cardPeople';
import CardCharts from './CardCharts';
import CardLimitStrip from './CardLimitStrip';
import { invoiceCompetenciaForDate } from '../../../lib/cardProjection';
import { linkableInvoicePayments } from '../../../lib/invoicePaymentLink';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const brl = (cents: number) => formatCurrency(fromCentavos(cents));

/** "Fatura de jan/2027": o mês em que a fatura vence (ou fecha, sem vencimento). */
export function invoiceTitle(inv: CardStatementInvoice): string {
  const ref = inv.dueDateISO ?? inv.closingDateISO;
  return `Fatura de ${MESES[Number(ref.slice(5, 7)) - 1] ?? '?'}/${ref.slice(0, 4)}`;
}

export const STATUS_LABEL: Record<CardInvoiceStatus, string> = {
  aberta: 'Aberta',
  futura: 'Futura',
  fechada: 'Fechada, a vencer',
  paga: 'Paga',
  parcial: 'Paga em parte',
  'sem-pagamento': 'Sem pagamento ligado',
};

const STATUS_CLASS: Record<CardInvoiceStatus, string> = {
  aberta: 'border-blue-500/25 bg-blue-500/10 text-blue-400',
  futura: 'border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted',
  fechada: 'border-amber-500/25 bg-amber-500/10 text-amber-400',
  paga: 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400',
  parcial: 'border-amber-500/25 bg-amber-500/10 text-amber-400',
  'sem-pagamento': 'border-quantum-border bg-quantum-bgSecondary text-quantum-fgMuted',
};

interface Props {
  card: CreditCardWithMetrics;
  transactions: readonly Transaction[];
  todayISO: string;
  onClose: () => void;
  /** Abre o registro de pagamento já na fatura escolhida (YYYY-MM). */
  onPay?: (competencia: string) => void;
  /** Liga um pagamento já gravado na conta à fatura escolhida (YYYY-MM). */
  onLinkPayment?: (payment: Transaction, competencia: string) => Promise<void>;
  /** Tira da fatura um pagamento que veio do extrato da conta (desfaz o vínculo). */
  onUnlinkPayment?: (payment: Transaction) => Promise<void>;
  /** Abre a aba Gastos neste cartão. */
  onOpenSpending?: () => void;
}

/** Pagamento que saiu de uma conta pelo extrato: pode ser desligado sem apagar nada. */
const cameFromStatement = (tx: Transaction) => Boolean(tx.accountId) && tx.source !== 'manual';

export default function CardStatementPanel({ card, transactions, todayISO, onClose, onPay, onLinkPayment, onUnlinkPayment, onOpenSpending }: Props) {
  const invoices = useMemo(() => buildCardStatement({
    cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, transactions, todayISO,
  }), [card.id, card.closingDay, card.dueDay, transactions, todayISO]);
  const people = useMemo(() => cardPeople(transactions.filter(tx => tx.cardId === card.id)), [card.id, transactions]);
  const [chosen, setChosen] = useState<string | null>(null);
  const selected = invoices.find(i => i.competencia === chosen) ?? defaultInvoice(invoices);
  const [linking, setLinking] = useState(false);
  const linkable = useMemo(
    () => (onLinkPayment && selected ? linkableInvoicePayments(selected, transactions) : []),
    [onLinkPayment, selected, transactions],
  );
  const link = async (payment: Transaction, competencia: string) => {
    if (!onLinkPayment || linking) return;
    setLinking(true);
    try { await onLinkPayment(payment, competencia); } finally { setLinking(false); }
  };
  const unlink = async (payment: Transaction) => {
    if (!onUnlinkPayment || linking) return;
    setLinking(true);
    try { await onUnlinkPayment(payment); } finally { setLinking(false); }
  };
  const payable = new Set(card.metrics.invoicePaymentOptions.map(o => o.competencia));

  return (
    <section aria-label={`Faturas do cartão ${card.name}`} className={`${moduleCard} p-4 space-y-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-quantum-fg">
            <CreditCard className="h-4 w-4 shrink-0" style={{ color: card.color }} aria-hidden="true" />
            <span className="truncate">Faturas do {card.name}</span>
          </h3>
          <p className="mt-0.5 text-xs text-quantum-fgMuted">Fecha dia {card.closingDay} e vence dia {card.dueDay}.</p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar faturas"
          className="grid min-h-11 min-w-11 place-items-center rounded-xl text-quantum-fgMuted hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <CardLimitStrip card={card} todayISO={todayISO} />

      {invoices.length === 0 || !selected ? (
        <p role="status" className="rounded-xl border border-quantum-border bg-quantum-bgSecondary p-4 text-sm text-quantum-fgMuted">
          Nenhuma compra ou pagamento ligado a este cartão ainda. Quando você lançar compras no cartão, ou ligar um pagamento de fatura a ele, as faturas aparecem aqui.
        </p>
      ) : (
        <>
          <div role="group" aria-label="Escolher fatura" className="flex gap-2 overflow-x-auto pb-1">
            {invoices.map(inv => {
              const active = inv.competencia === selected.competencia;
              return (
                <button
                  key={inv.competencia}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setChosen(inv.competencia)}
                  className={`flex min-h-11 shrink-0 flex-col items-start rounded-xl border px-3 py-1.5 text-left text-xs transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                    active ? 'border-quantum-accent/50 bg-quantum-cardHover text-quantum-fg' : 'border-quantum-border text-quantum-fgMuted hover:text-quantum-fg'
                  }`}
                >
                  <span className="font-semibold">{invoiceTitle(inv)}</span>
                  <span>{STATUS_LABEL[inv.status]}</span>
                </button>
              );
            })}
          </div>

          <div role="region" aria-label={invoiceTitle(selected)} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className={`rounded-md border px-2 py-0.5 text-xs font-semibold ${STATUS_CLASS[selected.status]}`}>
                {STATUS_LABEL[selected.status]}
              </span>
              <span className="text-xs text-quantum-fgMuted">
                Compras de {diaMes(selected.startDateISO)} até o fechamento em {diaMes(selected.closingDateISO)}
                {selected.dueDateISO ? ` · vence ${dataBR(selected.dueDateISO)}` : ''}
              </span>
            </div>

            <dl className="grid grid-cols-2 gap-2 text-center sm:grid-cols-4">
              {[
                ['Compras', selected.chargesCents],
                ['Estornos', selected.creditsCents],
                ['Pago', selected.paymentsCents],
                ['Falta pagar', selected.netCents],
              ].map(([label, cents]) => (
                <div key={label as string} className="rounded-xl bg-quantum-bgSecondary p-2.5">
                  <dt className="mb-1 text-xs text-quantum-fgMuted">{label}</dt>
                  <dd className="break-words font-mono text-xs font-semibold text-quantum-fg">{brl(cents as number)}</dd>
                </div>
              ))}
            </dl>

            {selected.withoutDetail && (
              <p className="text-xs text-quantum-fgMuted">
                As compras desta fatura não estão no Quantum. Por isso o valor pago continua contando como gasto no mês do pagamento; quando você lançar ou importar as compras, ele passa a ser só a quitação da fatura.
              </p>
            )}

            {selected.status === 'sem-pagamento' && (
              <p className="text-xs text-quantum-fgMuted">
                Nenhum pagamento está ligado a esta fatura no Quantum. Se você pagou pelo banco, ligue o pagamento a ela para a conta e o cartão baterem.
              </p>
            )}

            {linkable.length > 0 && (
              <div className="space-y-2 rounded-xl border border-quantum-border bg-quantum-bgSecondary p-3">
                <p className="text-xs text-quantum-fg">Este pagamento da conta tem o valor desta fatura:</p>
                <ul aria-label="Pagamentos que podem ser desta fatura" className="space-y-2">
                  {linkable.map(tx => (
                    <li key={tx.id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="min-w-0 break-words text-quantum-fgMuted">
                        {dataBR(String(tx.date))} · {tx.description} · <span className="font-mono">{brl(getTransactionAbsCentavos(tx))}</span>
                      </span>
                      <button
                        type="button"
                        disabled={linking}
                        onClick={() => void link(tx, selected.competencia)}
                        aria-label={`Ligar o pagamento ${tx.description} de ${dataBR(String(tx.date))} a esta fatura`}
                        className="min-h-11 rounded-xl border border-quantum-border px-3 font-semibold text-quantum-fg hover:bg-quantum-cardHover disabled:opacity-50"
                      >
                        Ligar a esta fatura
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {onPay && payable.has(selected.competencia) && selected.netCents > 0 && (
              <button
                type="button"
                onClick={() => onPay(selected.competencia)}
                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-blue-500/20 bg-blue-500/10 px-3 py-2 text-xs text-blue-400 transition-colors hover:border-blue-400/40 hover:text-blue-300 sm:w-auto"
              >
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" /> Pagar {invoiceTitle(selected).toLowerCase()}
              </button>
            )}

            {onOpenSpending && selected.purchases.length > 0 && (
              <button
                type="button"
                onClick={onOpenSpending}
                className="flex min-h-11 w-full items-center justify-center gap-1.5 rounded-xl border border-quantum-border px-3 text-xs font-semibold text-quantum-fg transition-colors hover:bg-quantum-cardHover"
              >
                <ChartPie className="h-3.5 w-3.5" aria-hidden="true" /> Ver para onde foi o dinheiro
              </button>
            )}

            <div>
              <h4 className="mb-1.5 text-xs font-semibold text-quantum-fg">Compras desta fatura</h4>
              {selected.purchases.length === 0 ? (
                <p className="text-xs text-quantum-fgMuted">Nenhuma compra lançada nesta fatura.</p>
              ) : (
                <ul aria-label="Compras desta fatura" className="divide-y divide-quantum-border rounded-xl border border-quantum-border">
                  {selected.purchases.map(tx => {
                    const credit = isIncome(tx.type);
                    const who = whoAndHow(tx, people);
                    return (
                      <li key={tx.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                        <div className="min-w-0">
                          <p className="truncate font-medium text-quantum-fg">{tx.description}</p>
                          <p className="text-quantum-fgMuted">
                            {diaMes(String(tx.date))} · {tx.category ?? 'Diversos'}
                            {tx.installmentIndex && tx.installmentCount ? ` · parcela ${tx.installmentIndex}/${tx.installmentCount}` : ''}
                          </p>
                          {who && <p className="text-quantum-fgMuted" title={who.title}>{who.label}{tx.cardFinal ? ` · final ${tx.cardFinal}` : ''}</p>}
                        </div>
                        <span className={`shrink-0 font-mono font-semibold ${credit ? 'text-emerald-400' : 'text-quantum-fg'}`}>
                          {credit ? '−' : ''}{brl(getTransactionAbsCentavos(tx))}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <CardCharts
              invoices={invoices}
              currentCompetencia={invoiceCompetenciaForDate(todayISO, card.closingDay)}
            />

            {selected.payments.length > 0 && (
              <div>
                <h4 className="mb-1.5 text-xs font-semibold text-quantum-fg">Pagamentos desta fatura</h4>
                <ul aria-label="Pagamentos desta fatura" className="divide-y divide-quantum-border rounded-xl border border-quantum-border">
                  {selected.payments.map(tx => (
                    <li key={tx.id} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-3 py-2 text-xs">
                      <span className="min-w-0 flex-1 truncate text-quantum-fgMuted">
                        {dataBR(String(tx.date))} · {tx.description}
                        {cameFromStatement(tx) && <span className="text-quantum-fgMuted"> · pelo extrato da conta</span>}
                      </span>
                      <span className="shrink-0 font-mono font-semibold text-emerald-400">{brl(getTransactionAbsCentavos(tx))}</span>
                      {onUnlinkPayment && cameFromStatement(tx) && (
                        <button
                          type="button"
                          disabled={linking}
                          onClick={() => void unlink(tx)}
                          aria-label={`Tirar o pagamento ${tx.description} de ${dataBR(String(tx.date))} desta fatura`}
                          className="min-h-11 shrink-0 rounded-xl px-2 font-semibold text-quantum-fgMuted underline-offset-2 hover:text-quantum-fg hover:underline disabled:opacity-50"
                        >
                          Não é desta fatura
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
