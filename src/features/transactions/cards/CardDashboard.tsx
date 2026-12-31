// Painel do cartão: quanto a pessoa deve, quando vence, o que já está
// comprometido nas próximas faturas e onde o cartão mais gasta. Só leitura.
import { useMemo, type ReactNode } from 'react';
import { CalendarClock, Info } from 'lucide-react';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { moduleCard } from '../../../shared/components/ui/ModuleLayout';
import { formatCurrency } from '../../../utils/formatters';
import { buildCardStatement } from '../../../lib/cardStatement';
import { daysBetween } from '../../../lib/cardInsights';
import { invoiceCompetenciaForDate, invoiceDueDateISO } from '../../../lib/cardProjection';
import { openInstallments, upcomingInvoices } from '../../../lib/cardInstallments';
import CardInstallments from './CardInstallments';
import CardSpendSummary from './CardSpendSummary';
import { formatDiaMes } from './cardDates';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const inDays = (days: number) => (days <= 0 ? 'hoje' : days === 1 ? 'amanhã' : `em ${days} dias`);

/** Tudo o que falta pagar no cartão: faturas a vencer e parcelas das próximas. */
export function cardOwedCents({ metrics }: CreditCardWithMetrics): number {
  return (metrics.closedInvoiceCents ?? 0) + metrics.faturaCents + (metrics.plannedCurrentCents ?? 0) + metrics.committedFutureCents;
}

/** O cartão desenhado, com o uso do limite. `ready` falso esconde os valores calculados. */
export function CardFace({ card, ready, limitUnconfirmed, children }: {
  card: CreditCardWithMetrics; ready: boolean; limitUnconfirmed: boolean; children: ReactNode;
}) {
  const limit = card.metrics.limitCents;
  const pct = limit > 0 ? Math.round((cardOwedCents(card) * 100) / limit) : 0;
  return (
    <section aria-label={`Cartão ${card.name}`} className={`${moduleCard} flex flex-col gap-4 p-4 lg:p-5`}>
      <div className="flex min-h-44 flex-col justify-between rounded-2xl bg-[#12332A] p-5 text-white">
        <div className="flex items-start justify-between gap-3">
          <h2 className="min-w-0 break-words text-lg font-semibold">{card.name}</h2>
          <span aria-hidden="true" className="mt-1 h-3 w-10 shrink-0 rounded-full" style={{ background: card.color ?? '#5FBF8F' }} />
        </div>
        <span aria-hidden="true" className="grid h-8 w-11 grid-cols-3 gap-px overflow-hidden rounded-md bg-[#8C7440] p-px">
          {Array.from({ length: 6 }, (_, i) => <span key={i} className="bg-[#D9BF86]" />)}
        </span>
        <dl className="flex gap-6 text-sm">
          <div><dt className="text-xs text-white/70">Fecha</dt><dd className="font-semibold">Dia {card.closingDay}</dd></div>
          <div><dt className="text-xs text-white/70">Vence</dt><dd className="font-semibold">Dia {card.dueDay}</dd></div>
        </dl>
      </div>
      <div>
        {ready && (
          <>
            <p className="flex items-baseline justify-between gap-3 text-sm">
              <span className="text-quantum-fgMuted">Limite usado</span>
              <span className="font-semibold tabular-nums text-quantum-fg">{pct}%</span>
            </p>
            <div role="progressbar" aria-label="Limite usado" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, pct)} className="mt-2 h-2 overflow-hidden rounded-full bg-quantum-bgSecondary">
              <div className={`h-full rounded-full ${pct >= 90 ? 'bg-quantum-red' : pct >= 70 ? 'bg-quantum-gold' : 'bg-quantum-accent'}`} style={{ width: `${Math.min(100, pct)}%` }} />
            </div>
          </>
        )}
        <dl className="mt-3 flex flex-wrap justify-between gap-3 text-sm">
          <div>
            <dt className="text-xs text-quantum-fgMuted">Limite livre estimado</dt>
            <dd className="font-semibold tabular-nums text-quantum-fg">{!ready || limitUnconfirmed ? 'Não confirmado' : brl(card.metrics.effectiveAvailableCents)}</dd>
          </div>
          <div className="text-right">
            <dt className="text-xs text-quantum-fgMuted">Limite total</dt>
            <dd className="font-semibold tabular-nums text-quantum-fg">{brl(limit)}</dd>
          </div>
        </dl>
      </div>
      {children}
    </section>
  );
}

interface Props {
  card: CreditCardWithMetrics;
  transactions: Transaction[];
  todayISO: string;
  /** Saldo de faturas já vencidas sem pagamento ligado: fica fora do total e pede conferência. */
  balanceToReviewCents: number;
  /** O cartão com limite e botões. */
  face: ReactNode;
  onOpenSpending: () => void;
}

export default function CardDashboard({ card, transactions, todayISO, balanceToReviewCents, face, onOpenSpending }: Props) {
  const { id, closingDay, dueDay, metrics: m } = card;
  const { statement, installments, invoices } = useMemo(() => ({
    statement: buildCardStatement({ cardId: id, closingDay, dueDay, transactions, todayISO }),
    installments: openInstallments({ cardId: id, closingDay, transactions, todayISO }),
    invoices: upcomingInvoices({ id, closingDay, dueDay }, transactions, todayISO),
  }), [id, closingDay, dueDay, transactions, todayISO]);

  const current = invoiceCompetenciaForDate(todayISO, closingDay);
  const closedCents = m.closedInvoiceCents ?? 0;
  const currentCents = m.faturaCents + (m.plannedCurrentCents ?? 0);
  const currentDue = invoiceDueDateISO(current, closingDay, dueDay);
  const total = cardOwedCents(card);
  const nextDue = closedCents > 0 && m.closedDueDateISO ? { iso: m.closedDueDateISO, cents: closedCents } : currentCents > 0 ? { iso: currentDue, cents: currentCents } : null;
  const parts = [
    { name: 'Fatura fechada', testId: 'fatura-fechada', hint: m.closedDueDateISO ? `vence ${formatDiaMes(m.closedDueDateISO)}` : '', cents: closedCents, color: 'var(--q-chart-4)', show: closedCents > 0 },
    { name: 'Fatura atual', testId: 'fatura-atual', hint: currentCents > 0 ? `aberta, vence ${formatDiaMes(currentDue)}` : 'aberta, sem compras', cents: currentCents, color: 'var(--q-accent)', show: true },
    { name: 'Faturas seguintes', testId: 'faturas-seguintes', hint: m.futureInvoices.length > 0 ? `parcelas em ${m.futureInvoices.length} ${m.futureInvoices.length === 1 ? 'fatura' : 'faturas'}` : 'nenhuma parcela', cents: m.committedFutureCents, color: 'var(--q-chart-1)', show: m.committedFutureCents > 0 },
  ].filter(p => p.show);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(18rem,24rem)_minmax(0,1fr)]">
        {face}
        <section aria-label="Quanto você deve no cartão" className={`${moduleCard} flex min-w-0 flex-col justify-between gap-6 p-4 max-lg:order-first lg:p-6`}>
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h2 className="text-sm text-quantum-fgMuted">Você deve neste cartão</h2>
              <p className="mt-1 break-words text-4xl font-semibold tabular-nums tracking-tight text-quantum-fg lg:text-5xl">{brl(total)}</p>
              <p className="mt-1 text-xs text-quantum-fgMuted">Faturas a pagar e todas as parcelas que ainda vão cair.</p>
            </div>
            {nextDue && (
              <p className="flex items-center gap-3 rounded-xl bg-quantum-bgSecondary px-4 py-3 text-sm text-quantum-fg">
                <CalendarClock aria-hidden="true" className="h-5 w-5 shrink-0 text-quantum-accent" />
                <span><span className="block text-xs text-quantum-fgMuted">Próximo vencimento {inDays(daysBetween(todayISO, nextDue.iso))}</span>
                  <strong className="font-semibold tabular-nums">{formatDiaMes(nextDue.iso)}, {brl(nextDue.cents)}</strong></span>
              </p>
            )}
          </div>
          <div>
            {total > 0 && (
              <div aria-hidden="true" className="flex h-4 gap-0.5 overflow-hidden rounded-full">
                {parts.filter(p => p.cents > 0).map(p => <span key={p.name} className="min-w-1" style={{ flex: `${p.cents} 1 0%`, background: p.color }} />)}
              </div>
            )}
            <dl className="mt-4 flex flex-col gap-4 sm:flex-row">
              {parts.map(p => (
                <div key={p.name} data-testid={p.testId} className="min-w-0 flex-1">
                  <dt className="flex items-center gap-2 text-sm text-quantum-fg"><span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: p.color }} /><span>{p.name}</span></dt>
                  <dd className="mt-1 break-words text-xl font-semibold tabular-nums text-quantum-fg">{brl(p.cents)}</dd>
                  {p.hint && <dd className="text-xs text-quantum-fgMuted">{p.hint}</dd>}
                </div>
              ))}
            </dl>
          </div>
          {balanceToReviewCents > 0 && (
            <div className="flex gap-2.5 rounded-xl bg-quantum-bgSecondary p-3 text-xs text-quantum-fg">
              <Info aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-quantum-gold" />
              <div>
                <p><span>Saldo a conferir em faturas fechadas</span> <strong className="tabular-nums">{brl(balanceToReviewCents)}</strong></p>
                <p className="mt-0.5 text-quantum-fgMuted">Já venceram e não têm pagamento ligado. Ficam fora do total: confira em Ver faturas.</p>
              </div>
            </div>
          )}
        </section>
      </div>
      {/* O mês escolhido no gráfico filtra a lista ao lado. */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <CardInstallments card={card} invoices={invoices} installments={installments} />
      </div>
      <CardSpendSummary statement={statement} onOpen={onOpenSpending} />
    </div>
  );
}
