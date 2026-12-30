/**
 * invoicePaymentLink.ts — pagamentos já gravados que podem quitar uma fatura.
 * Motor puro, sem I/O.
 *
 * Sugere só o que é seguro: saída de uma conta, ainda sem cartão e sem fatura,
 * com o valor exato do que falta pagar e data perto do vencimento. A tela
 * mostra a sugestão e a pessoa confirma. Na importação de uma fatura, o
 * pagamento único com o valor exato já é ligado (paymentForImportedInvoice).
 */
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense } from '../utils/transactionUtils';
import { buildCardStatement, type CardStatementInvoice } from './cardStatement';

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

/**
 * Fatura importada depois do extrato: o pagamento dela já está na conta, sem
 * vínculo. Devolve esse pagamento quando ele é o único com o valor exato da
 * fatura (já somadas as compras que acabaram de entrar) e data perto do
 * vencimento. Dois candidatos ou nenhum: null, a pessoa liga na tela do cartão.
 */
export function paymentForImportedInvoice(input: {
  cardId: string;
  closingDay: number;
  dueDay?: number;
  /** Competência da fatura importada (YYYY-MM, início da janela). */
  competencia: string;
  /** Lançamentos já gravados antes da importação. */
  existing: readonly Transaction[];
  /** Linhas da fatura que acabaram de ser gravadas. */
  imported: readonly Transaction[];
  todayISO: string;
  /**
   * A descrição diz que é pagamento deste cartão? Valor e data sozinhos não
   * bastam para ligar sem a pessoa (um aluguel pode ter o mesmo valor).
   */
  paysThisCard: (description: string) => boolean;
}): Transaction | null {
  const { cardId, closingDay, dueDay, competencia, existing, imported, todayISO, paysThisCard } = input;
  const invoice = buildCardStatement({
    cardId, closingDay, ...(dueDay !== undefined ? { dueDay } : {}),
    transactions: [...existing, ...imported], todayISO,
  }).find(inv => inv.competencia === competencia);
  if (!invoice) return null;
  const found = linkableInvoicePayments(invoice, existing).filter(tx => paysThisCard(tx.description ?? ''));
  return found.length === 1 ? found[0]! : null;
}
