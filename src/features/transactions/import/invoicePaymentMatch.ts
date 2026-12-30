// Reconhece, num extrato importado, o pagamento da fatura do cartão.
//
// Sem isso "PAGTO FATURA ITAU CARD" entra como despesa comum e quem também
// lança as compras do cartão vê o gasto do mês duas vezes: nas compras e no
// pagamento. Com o vínculo (cardId + paidInvoiceMonth) o pagamento abate a
// fatura e só sai da conta uma vez.
//
// Motor puro, sem I/O. Centavos inteiros.
import type { CreditCard, Transaction } from '../../../shared/types/transaction';
import { projectCardInvoices } from '../../../lib/cardProjection';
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
  // Extrato do Itaú: só o nome do cartão, como "ITAU BLACK 3110 4286" (débito
  // automático) ou "INT MC BLACK" (pago pelo app do banco).
  /^(INT )?(ITAU|MC) (VISA|MASTERCARD|BLACK|PLATINUM|GOLD|INFINITE|SIGNATURE)\b/,
];

/** A descrição parece pagamento de fatura de cartão? */
export function looksLikeInvoicePayment(description: string): boolean {
  const d = normalize(description);
  // estorno/crédito na fatura não é pagamento feito pela conta
  if (/\bESTORNO\b|\bCASHBACK\b/.test(d)) return false;
  return INVOICE_PATTERNS.some(p => p.test(d));
}

type ImportCard = Pick<CreditCard, 'id' | 'name' | 'closingDay' | 'dueDay' | 'limit'> & { active?: boolean };

export interface ImportInvoiceTarget {
  key: string;
  cardId: string;
  cardName: string;
  competencia: string;
  closingDateISO: string;
  dueDateISO: string | null;
  /** Quanto falta pagar desta fatura no Quantum (compras − estornos − pagamentos ligados). */
  netCents: number;
  /** Situação na data do pagamento: aberta, fechada a vencer ou já vencida. */
  status: 'open' | 'closed' | 'past-due-date';
}

/** A data do pagamento delimita o histórico exibido, mas nunca escolhe a fatura. */
export function listImportInvoiceTargets(
  dateISO: string,
  cards: readonly ImportCard[],
  existing: Transaction[],
): ImportInvoiceTarget[] {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO)) return [];
  return cards.filter(card => card.active !== false).flatMap(card => {
    const projection = projectCardInvoices({
      cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: 0 as Centavos,
      transactions: existing, referenceDateISO: dateISO,
    });
    return projection.invoicePaymentOptions.map(option => ({
      key: JSON.stringify([card.id, option.competencia]),
      cardId: card.id,
      cardName: card.name,
      competencia: option.competencia,
      closingDateISO: option.closingDateISO,
      dueDateISO: option.dueDateISO,
      netCents: option.netCents,
      status: option.status,
    }));
  });
}

/** Uma opção desaparecida exige nova escolha, em vez de trocar o destino. */
export function applyConfirmedInvoiceTarget<T extends Pick<Transaction, 'cardId' | 'paidInvoiceMonth'>>(
  transaction: T,
  selectedKey: string,
  targets: readonly ImportInvoiceTarget[],
): T {
  if (!selectedKey) return transaction;
  const target = targets.find(option => option.key === selectedKey);
  if (!target) throw new Error('A fatura selecionada mudou. Revise o vínculo antes de importar.');
  if (transaction.paidInvoiceMonth !== undefined) return transaction;
  return { ...transaction, cardId: target.cardId, paidInvoiceMonth: target.competencia };
}

function nameTokens(name: string): string[] {
  return normalize(name)
    .split(/[^A-Z0-9]+/)
    .filter(t => t.length >= 3 && !['CARTAO', 'CARD', 'CREDITO', 'BANCO', 'VISA', 'MASTER'].includes(t));
}

/** "PERSONNALITE" e "PERSONALITE" são o mesmo nome: letra repetida não decide. */
const collapseRepeats = (text: string) => text.replace(/([A-Z])\1+/g, '$1');

export function mentionsCard(description: string, cardName: string): boolean {
  const desc = collapseRepeats(normalize(description));
  return nameTokens(cardName).some(t => desc.includes(collapseRepeats(t)));
}

/**
 * Para cada saída do extrato que parece pagamento de fatura, sugere o cartão.
 * Critérios, nesta ordem: valor igual ao da fatura fechada no dia do pagamento
 * e nome do cartão na descrição; com um cartão só, ele mesmo.
 */
export function detectInvoicePayments(
  imported: ReadonlyArray<Pick<Transaction, 'type' | 'description' | 'date' | 'value_cents' | 'paidInvoiceMonth'> & { id: string }>,
  cards: readonly ImportCard[],
  existing: Transaction[],
): InvoicePaymentSuggestion[] {
  const activeCards = cards.filter(c => c.active !== false);
  if (activeCards.length === 0) return [];
  const out: InvoicePaymentSuggestion[] = [];
  for (const tx of imported) {
    if (tx.type !== 'saida' || tx.paidInvoiceMonth !== undefined || !looksLikeInvoicePayment(tx.description ?? '')) continue;
    const desc = normalize(tx.description ?? '');
    const date = String(tx.date ?? '').slice(0, 10);
    let best: string | null = null;
    let bestScore = 0;
    for (const card of activeCards) {
      let score = 0;
      if (mentionsCard(desc, card.name)) score += 1;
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
      else if (score > 0 && score === bestScore) best = null;
    }
    if (best === null && activeCards.length === 1) best = activeCards[0]!.id;
    out.push({ txId: tx.id, cardId: best });
  }
  return out;
}

/**
 * Fatura ligada sozinha ao pagamento achado no extrato.
 * - exact: o valor pago é exatamente o que falta de uma fatura só, aberta ou
 *   paga perto do vencimento. É o caso comum ("FATURA PAGA" no dia seguinte
 *   ao fechamento) e não precisa de conferência.
 * - different: o cartão é certo, há uma fatura só fechada naquela data, mas o
 *   valor não bate (pagou parte ou a mais). Liga, e a tela mostra a diferença.
 * Na dúvida (duas faturas com o mesmo valor, cartão incerto) não liga: ligar
 * errado é pior que deixar a pessoa escolher.
 */
export type AutoInvoiceLink =
  | { key: string; kind: 'exact' }
  | { key: string; kind: 'different'; invoiceCents: number };

/** Pago adiantado no app do banco ou no próximo dia útil depois do vencimento. */
const DAYS_AFTER_DUE = 10;

function addDaysISO(iso: string, days: number): string {
  const ms = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function paidNearClosing(target: ImportInvoiceTarget, dateISO: string): boolean {
  if (target.status === 'open') return true;
  const limit = addDaysISO(target.dueDateISO ?? target.closingDateISO, DAYS_AFTER_DUE);
  return target.closingDateISO <= dateISO && dateISO <= limit;
}

export function autoInvoiceLink(
  tx: { date?: string | null; value_cents?: number | null; description?: string | null },
  suggestion: InvoicePaymentSuggestion,
  targets: readonly ImportInvoiceTarget[],
  cards: readonly Pick<ImportCard, 'id' | 'name'>[] = [],
): AutoInvoiceLink | null {
  const cents = Math.abs(Number(tx.value_cents ?? 0));
  const date = String(tx.date ?? '').slice(0, 10);
  const description = tx.description ?? '';
  if (!Number.isSafeInteger(cents) || cents <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  // Nome que casa com mais de um cartão (Itaú Black x Itaú Platinum) não decide: a pessoa escolhe.
  const namedCards = cards.filter(card => mentionsCard(description, card.name)).map(card => card.id);
  if (namedCards.length > 1) return null;
  const named = namedCards[0];
  // Com o nome do cartão na descrição, só ele concorre; sem nome, todos os cartões
  // concorrem pelo valor (um pagamento genérico pode ser adiantamento de outro cartão).
  const eligible = targets.filter(t => t.netCents > 0
    && (named === undefined || t.cardId === named)
    && paidNearClosing(t, date));
  const pool = eligible.filter(t => suggestion.cardId === null || t.cardId === suggestion.cardId);

  const exact = eligible.filter(t => t.netCents === cents);
  if (exact.length === 1 && (suggestion.cardId === null || exact[0]!.cardId === suggestion.cardId)) {
    return { key: exact[0]!.key, kind: 'exact' };
  }
  if (exact.length > 0 || suggestion.cardId === null) return null;

  // Valor diferente só liga com o nome do cartão na descrição ("FATURA ENERGIA" não serve).
  const closed = pool.filter(t => t.status !== 'open' && mentionsCard(description, t.cardName));
  if (closed.length !== 1) return null;
  return { key: closed[0]!.key, kind: 'different', invoiceCents: closed[0]!.netCents };
}
