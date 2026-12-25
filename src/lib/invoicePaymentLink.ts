/**
 * invoicePaymentLink.ts — pagamentos já gravados que podem quitar uma fatura.
 * Motor puro, sem I/O.
 *
 * Sugere só o que é seguro: saída de uma conta, ainda sem cartão e sem fatura,
 * com o valor exato do que falta pagar e data perto do vencimento. A tela
 * mostra a sugestão e a pessoa confirma; nada é ligado sozinho.
 */
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense } from '../utils/transactionUtils';
import type { CardStatementInvoice } from './cardStatement';

/** Pago adiantado no app do banco ou no próximo dia útil depois do vencimento. */
const DAYS_AROUND_DUE = 10;

const dayNumber = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`) / 86_400_000;

export function linkableInvoicePayments(
  invoice: Pick<CardStatementInvoice, 'netCents' | 'dueDateISO' | 'closingDateISO' | 'status'>,
  transactions: readonly Transaction[],
): Transaction[] {
  if (invoice.netCents <= 0 || (invoice.status !== 'sem-pagamento' && invoice.status !== 'fechada')) return [];
  const reference = dayNumber(invoice.dueDateISO ?? invoice.closingDateISO);
  const distance = (tx: Transaction) => Math.abs(dayNumber(String(tx.date ?? '')) - reference);
  return transactions
    .filter(tx => isExpense(tx.type) && tx.isDeleted !== true && !tx.deletedAt
      && !!tx.accountId && !tx.cardId && tx.paidInvoiceMonth === undefined
      && tx.installmentGroupId === undefined
      && getTransactionAbsCentavos(tx) === invoice.netCents
      && distance(tx) <= DAYS_AROUND_DUE)
    .sort((a, b) => distance(a) - distance(b));
}
