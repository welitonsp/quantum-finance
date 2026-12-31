/**
 * Dívidas · lote A — saldo a vencer de cada cartão, como dívida derivada.
 *
 * Não grava nada: lê as métricas que `useCreditCards` já calcula
 * (`projectCardInvoices`): fatura fechada a pagar + fatura atual + parcelas
 * futuras (gravadas ou previstas pela fatura importada). O saldo cai sozinho quando um pagamento de fatura é lançado ou
 * importado com o vínculo ao cartão. Puro, sem I/O. Centavos inteiros.
 */
import type { Centavos } from '../../shared/types/money';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { cardsWithUnconfirmedInvoicePayments, futureInvoiceDueMonth, projectCardInvoices } from '../../lib/cardProjection';
import { cardCommitment, openInstallments } from '../../lib/cardInstallments';

export interface CardDebt {
  cardId: string;
  name: string;
  /** Fatura fechada ainda a pagar. */
  closedCents: Centavos;
  /** Vencimento da fatura fechada (YYYY-MM-DD), quando há saldo. */
  closedDueDateISO: string | null;
  /** Fatura atual (aberta), com as parcelas que ainda vão entrar nela. */
  currentCents: Centavos;
  /** Parcelas das próximas faturas. */
  futureCents: Centavos;
  /** Quantas faturas futuras têm parcela. */
  futureMonths: number;
  /** Mês (YYYY-MM) em que vence a última fatura com parcela, ou null. */
  lastDueMonth: string | null;
  /** Total a vencer = fechada + atual + futuras. */
  totalCents: Centavos;
}

function safeCents(value: unknown): Centavos {
  return (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0) as Centavos;
}

/**
 * Pagamento de fatura com data depois de hoje (agendado) ou sem data válida ainda não abate
 * o saldo da dívida: para esses cartões, refaz a projeção só com pagamentos até hoje.
 */
export function cardsWithConfirmedPayments(
  cards: readonly CreditCardWithMetrics[], transactions: Transaction[], todayISO: string,
): readonly CreditCardWithMetrics[] {
  const affected = cardsWithUnconfirmedInvoicePayments(transactions, todayISO);
  if (affected.size === 0) return cards;
  return cards.map(card => {
    if (!affected.has(card.id)) return card;
    const p = projectCardInvoices({
      cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: card.metrics.limitCents,
      transactions, referenceDateISO: todayISO, paymentCutoff: 'reference-date',
    });
    return {
      ...card,
      metrics: {
        ...card.metrics,
        faturaCents: p.currentInvoiceCents,
        closedInvoiceCents: p.closedInvoiceCents,
        closedDueDateISO: p.closedDueDateISO,
        ...cardCommitment(p, card.metrics.limitCents, openInstallments({ cardId: card.id, closingDay: card.closingDay, transactions, todayISO })),
      },
    };
  });
}

/** Cartões ativos com saldo a vencer, do maior para o menor. */
export function buildCardDebts(cards: readonly CreditCardWithMetrics[]): CardDebt[] {
  const list: CardDebt[] = [];
  for (const card of cards) {
    if (card.active === false) continue;
    const m = card.metrics;
    const closedCents = safeCents(m.closedInvoiceCents);
    const currentCents = (safeCents(m.faturaCents) + safeCents(m.plannedCurrentCents)) as Centavos;
    const future = (m.futureInvoices ?? []).filter(f => safeCents(f.netCents) > 0);
    const futureCents = future.reduce((sum, f) => sum + safeCents(f.netCents), 0) as Centavos;
    const totalCents = (closedCents + currentCents + futureCents) as Centavos;
    if (totalCents <= 0) continue;
    // A competência é o início da janela da fatura; o mês que importa é o do vencimento.
    const competencias = future.map(f => f.competencia).sort();
    const lastCompetencia = competencias[competencias.length - 1];
    list.push({
      cardId: card.id,
      name: card.name,
      closedCents,
      closedDueDateISO: closedCents > 0 ? (m.closedDueDateISO ?? null) : null,
      currentCents,
      futureCents,
      futureMonths: future.length,
      lastDueMonth: lastCompetencia ? futureInvoiceDueMonth(lastCompetencia, card.closingDay, card.dueDay) : null,
      totalCents,
    });
  }
  return list.sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, 'pt-BR'));
}

export function sumCardDebts(list: readonly CardDebt[]): Centavos {
  return list.reduce((sum, d) => sum + d.totalCents, 0) as Centavos;
}

const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "2027-03" → "mar/27". Valor fora do formato volta como veio. */
export function competenciaLabel(competencia: string): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(competencia);
  if (!m) return competencia;
  return `${MONTHS[Number(m[2]) - 1] ?? ''}/${(m[1] ?? '').slice(2)}`;
}

/** "2026-12-25" → "25/12". */
export function dayMonthLabel(iso: string): string {
  const m = /^\d{4}-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[2]}/${m[1]}` : iso;
}
