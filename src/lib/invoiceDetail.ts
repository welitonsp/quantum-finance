/**
 * invoiceDetail.ts — regra "fatura sem detalhe". Motor puro, sem React e sem I/O.
 *
 * Pagamento de fatura normalmente não é gasto: as compras do cartão já contaram.
 * Mas quem só tem o extrato da conta (sem as compras do cartão) perderia o gasto
 * do mês inteiro ao ligar o pagamento ao cartão. Por isso, enquanto a fatura que
 * o pagamento quitou não tiver nenhuma compra lançada, ele continua contando
 * como gasto. Quando as compras entram, o pagamento vira transferência sozinho.
 *
 * Mesma regra de public.invoice_has_purchases no banco (dashboard_totals):
 * compra = saída com o cartão e sem `paidInvoiceMonth`, na janela da fatura
 * (invoiceCompetenciaForDate com o dia de fechamento do cartão).
 */
import type { CreditCard, Transaction } from '../shared/types/transaction';
import { isExpense } from '../utils/transactionUtils';
import { invoiceCompetenciaForDate } from './cardProjection';

type CardClosing = Pick<CreditCard, 'id' | 'closingDay'>;

const isActive = (tx: Transaction) => tx.isDeleted !== true && !tx.deletedAt;
const dateOf = (tx: Transaction) => String(tx.date || tx.createdAt || '').slice(0, 10);
const key = (cardId: string, competencia: string) => `${cardId}|${competencia}`;

/** Faturas (cartão|competência) que têm pelo menos uma compra lançada. */
export function invoicesWithPurchases(
  transactions: readonly Transaction[],
  cards: readonly CardClosing[],
): Set<string> {
  const closingById = new Map(cards.map(c => [c.id, c.closingDay]));
  const out = new Set<string>();
  for (const tx of transactions) {
    if (!tx.cardId || tx.paidInvoiceMonth !== undefined || !isActive(tx) || !isExpense(tx.type)) continue;
    const closingDay = closingById.get(tx.cardId);
    const date = dateOf(tx);
    if (closingDay === undefined || !/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    out.add(key(tx.cardId, invoiceCompetenciaForDate(date, closingDay)));
  }
  return out;
}

/**
 * Marca `invoiceWithoutDetail` nos pagamentos de fatura sem compras lançadas.
 * Devolve o mesmo array quando nada muda, para não quebrar memorização.
 * Cartão desconhecido: deixa como está (o pagamento segue fora do gasto).
 */
export function markInvoicesWithoutDetail<T extends Transaction>(
  transactions: T[],
  cards: readonly CardClosing[],
): T[] {
  const hasPayment = transactions.some(tx => tx.paidInvoiceMonth !== undefined || tx.invoiceWithoutDetail !== undefined);
  if (!hasPayment) return transactions;
  const known = new Set(cards.map(c => c.id));
  const detailed = invoicesWithPurchases(transactions, cards);
  let changed = false;
  const out = transactions.map(tx => {
    const shouldMark = tx.paidInvoiceMonth !== undefined && !!tx.cardId && known.has(tx.cardId)
      && !detailed.has(key(tx.cardId, tx.paidInvoiceMonth));
    if (shouldMark === (tx.invoiceWithoutDetail === true)) return tx;
    changed = true;
    if (shouldMark) return { ...tx, invoiceWithoutDetail: true };
    const rest = { ...tx };
    delete rest.invoiceWithoutDetail;
    return rest;
  });
  return changed ? out : transactions;
}
