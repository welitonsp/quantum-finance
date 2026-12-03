// Reconhece, num extrato importado, o pagamento da fatura do cartão.
//
// Sem isso "PAGTO FATURA ITAU CARD" entra como despesa comum e quem também
// lança as compras do cartão vê o gasto do mês duas vezes: nas compras e no
// pagamento. Com o vínculo (cardId + paidInvoiceMonth) o pagamento abate a
// fatura e só sai da conta uma vez.
//
// Motor puro, sem I/O. Centavos inteiros.
import type { CreditCard, Transaction } from '../../../shared/types/transaction';
import { invoiceCompetenciaForDate, projectCardInvoices } from '../../../lib/cardProjection';
import type { Centavos } from '../../../shared/types/money';

export interface InvoicePaymentSuggestion {
  /** id da linha do extrato (ParsedTransaction.id). */
  txId: string;
  /** Cartão sugerido; null quando há mais de um cartão e nada indica qual. */
  cardId: string | null;
}

function normalize(text: string): string {
  return text.normalize('NFD').replace(/[̀-ͯ]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
}

const INVOICE_PATTERNS: readonly RegExp[] = [
  /\bFATURA\b/,
  /\bFAT\b/,
  /\b(PAG|PAGTO|PGTO|PAGAMENTO|PAGAMENTOS)\b.*\b(CARTAO|CARD)\b/,
  /\b(CARTAO|CARD)\b.*\b(PAG|PAGTO|PGTO|PAGAMENTO)\b/,
];

/** A descrição parece pagamento de fatura de cartão? */
export function looksLikeInvoicePayment(description: string): boolean {
  const d = normalize(description);
  // estorno/crédito na fatura não é pagamento feito pela conta
  if (/\bESTORNO\b|\bCASHBACK\b/.test(d)) return false;
  return INVOICE_PATTERNS.some(p => p.test(d));
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Fatura que um pagamento feito em `dateISO` quita: a última que fechou antes
 * dele. Rotulada pelo mês de início da janela, como paidInvoiceMonth.
 */
export function paidInvoiceMonthForPayment(dateISO: string, closingDay: number): string {
  return shiftMonth(invoiceCompetenciaForDate(dateISO, closingDay), -1);
}

function nameTokens(name: string): string[] {
  return normalize(name)
    .split(/[^A-Z0-9]+/)
    .filter(t => t.length >= 3 && !['CARTAO', 'CARD', 'CREDITO', 'BANCO', 'VISA', 'MASTER'].includes(t));
}

/**
 * Para cada saída do extrato que parece pagamento de fatura, sugere o cartão.
 * Critérios, nesta ordem: valor igual ao da fatura fechada no dia do pagamento
 * e nome do cartão na descrição; com um cartão só, ele mesmo.
 */
export function detectInvoicePayments(
  imported: ReadonlyArray<Pick<Transaction, 'type' | 'description' | 'date' | 'value_cents'> & { id: string }>,
  cards: ReadonlyArray<Pick<CreditCard, 'id' | 'name' | 'closingDay' | 'dueDay' | 'limit'> & { active?: boolean }>,
  existing: Transaction[],
): InvoicePaymentSuggestion[] {
  const activeCards = cards.filter(c => c.active !== false);
  if (activeCards.length === 0) return [];
  const out: InvoicePaymentSuggestion[] = [];
  for (const tx of imported) {
    if (tx.type !== 'saida' || !looksLikeInvoicePayment(tx.description ?? '')) continue;
    const desc = normalize(tx.description ?? '');
    const date = String(tx.date ?? '').slice(0, 10);
    let best: string | null = null;
    let bestScore = 0;
    for (const card of activeCards) {
      let score = 0;
      if (nameTokens(card.name).some(t => desc.includes(t))) score += 1;
      if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        const p = projectCardInvoices({
          cardId: card.id,
          closingDay: card.closingDay,
          dueDay: card.dueDay,
          limitCents: 0 as Centavos,
          transactions: existing,
          referenceDateISO: date,
        });
        if (p.closedInvoiceCents > 0 && p.closedInvoiceCents === tx.value_cents) score += 2;
      }
      if (score > bestScore) { bestScore = score; best = card.id; }
    }
    if (best === null && activeCards.length === 1) best = activeCards[0]!.id;
    out.push({ txId: tx.id, cardId: best });
  }
  return out;
}
