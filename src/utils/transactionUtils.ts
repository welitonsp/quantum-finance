import type { Transaction } from '../shared/types/transaction';
import { absCentavos, toCentavos, type Centavos } from '../shared/types/money';

export const isTransfer = (t: string): boolean =>
  t === 'transferencia';

export const isIncome = (t: string): boolean =>
  !isTransfer(t) && (t === 'entrada' || t === 'receita');

export const isExpense = (t: string): boolean =>
  !isTransfer(t) && (t === 'saida' || t === 'despesa');

/** Convenience overload accepting a full Transaction object. */
export const isIncomeTx = (tx: Transaction): boolean => isIncome(tx.type);
export const isExpenseTx = (tx: Transaction): boolean => isExpense(tx.type);

/**
 * Pagamento de fatura que NÃO conta como gasto: carrega `paidInvoiceMonth` e a
 * fatura tem compras lançadas (a compra já registrou o custo).
 *
 * Exceção "fatura sem detalhe": quando nenhuma compra daquela fatura está no
 * Quantum (`invoiceWithoutDetail`), o pagamento continua contando como gasto,
 * mesma regra do dashboard_totals no banco. Para a conta da fatura e do saldo
 * do cartão use `paidInvoiceMonth` direto: lá ele é sempre pagamento.
 */
export const isInvoicePayment = (
  tx: Pick<Transaction, 'paidInvoiceMonth'> & { invoiceWithoutDetail?: boolean | undefined },
): boolean =>
  tx.paidInvoiceMonth !== undefined && tx.invoiceWithoutDetail !== true;

/**
 * Aplicação ou resgate de investimento: o dinheiro só muda de lugar (conta
 * corrente ↔ investimento), não é receita nem despesa. Reconhece:
 * - saída na categoria Investimento (aporte);
 * - descrição com "resgate", "res aplic" ou "aplic"/"aplicação" (extratos
 *   Itaú, Nubank, Inter…), exceto quando fala de rendimento ("rend pago
 *   aplic aut" é rendimento de verdade).
 */
export function isInvestmentMovement(tx: Pick<Transaction, 'type' | 'category' | 'description'>): boolean {
  if (isExpense(tx.type) && (tx.category ?? '').trim().toLowerCase() === 'investimento') return true;
  const d = (tx.description ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  if (/\brend/.test(d)) return false;
  return /\bresgate\b|\bres aplic|\baplic(?:acao|acoes|\b)/.test(d);
}

const CARD_PAYMENT_LINE = /\b(PAG|PAGTO|PGTO|PAGAMENTO|PAGAMENTOS|FATURA|DEB(ITO)?\s+AUT(OMATICO)?)\b/;
const CARD_EXPLICIT_CREDIT = /\b(ESTORNO|CASHBACK|REEMBOLSO|DEVOLUCAO)\b/;
const CARD_OTHER_PAYMENT_LINE = /\bPAYMENTS?\b/;

/** Só abate créditos explicitamente identificados; termos de pagamento tornam a linha ambígua. */
export function isExplicitCardCreditLine(description: unknown): boolean {
  const d = String(description ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  return CARD_EXPLICIT_CREDIT.test(d) && !CARD_PAYMENT_LINE.test(d) && !CARD_OTHER_PAYMENT_LINE.test(d);
}

/**
 * Estorno de cartão: crédito que abate a fatura. Reduz o gasto e não é receita
 * (mesma regra de dashboard_totals no banco).
 */
export const isCardRefund = (
  tx: Pick<Transaction, 'type'> & Partial<Pick<Transaction, 'cardId' | 'paidInvoiceMonth' | 'description'>>,
): boolean =>
  isIncome(tx.type) && Boolean(tx.cardId) && tx.paidInvoiceMonth === undefined && isExplicitCardCreditLine(tx.description);

const CARD_PIX_CREDIT = /^CREDITO LIBERAD[OA]? PIX\b/;
const CARD_PIX_DEBIT = /^(PIX CARTAO|EST CRED LIB PIX)\b/;

/**
 * Pix pago com o cartão, visto no extrato da conta: o banco credita o valor
 * ("CREDITO LIBERAD PIX"), o Pix sai ("PIX CARTAO") e a compra vem na fatura.
 * O par da conta se anula: não é receita nem gasto (mesma regra de
 * card_pix_bridge no banco). Só vale para linha importada fora do cartão.
 */
export function isCardPixBridge(
  tx: Pick<Transaction, 'type'> & Partial<Pick<Transaction, 'cardId' | 'description' | 'source'>>,
): boolean {
  if (tx.cardId || !isImportedTransaction(tx)) return false;
  const d = String(tx.description ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().trim();
  return isIncome(tx.type) ? CARD_PIX_CREDIT.test(d) : isExpense(tx.type) && CARD_PIX_DEBIT.test(d);
}

/**
 * Classificação do orçamento; não usar para conciliar os saldos das contas.
 * Estorno de cartão é 'expense' com valor negativo: some com `budgetFlowCents`.
 */
export function budgetFlowDirection(tx: Transaction): 'income' | 'expense' | null {
  if (isTransfer(tx.type) || isInvoicePayment(tx) || isInvestmentMovement(tx) || isCardPixBridge(tx)) return null;
  if (isCardRefund(tx)) return 'expense';
  if (isIncome(tx.type)) return 'income';
  return isExpense(tx.type) ? 'expense' : null;
}

/** Valor a somar na direção de `budgetFlowDirection`: negativo só no estorno de cartão. */
export function budgetFlowCents(tx: Transaction): number {
  const cents = getTransactionAbsCentavos(tx);
  return isCardRefund(tx) ? -cents : cents;
}

/**
 * Returns true for real consumption expenses, excluding invoice payments and the account side of a Pix paid with the card.
 * Use this — not `isExpense`/`isExpenseTx` — in spending, budget, and category analytics.
 */
export const isConsumptionExpense = (tx: Transaction): boolean =>
  isExpenseTx(tx) && !isInvoicePayment(tx) && !isCardPixBridge(tx);

/**
 * Quanto o lançamento soma ao gasto de um limite de orçamento: consumo positivo,
 * estorno de cartão negativo, o resto zero. Sem `value_cents`, não conta.
 */
export function budgetSpentCents(tx: Transaction): Centavos {
  if (tx.value_cents === undefined) return 0 as Centavos;
  if (!isCardRefund(tx) && !isConsumptionExpense(tx)) return 0 as Centavos;
  return budgetFlowCents(tx) as Centavos;
}

/**
 * Canonical read helper for financial calculations.
 * v2 documents must contain value_cents. Legacy `value` is only converted when
 * the document is explicitly pre-v2/unknown, so new corrupt writes do not get
 * silently interpreted as money.
 */
export function getTransactionCentavos(tx: Pick<Transaction, 'value_cents' | 'value' | 'schemaVersion'>): Centavos | null {
  if (tx.value_cents !== undefined) return tx.value_cents;
  if (tx.schemaVersion === 2) return null;
  if (tx.value === undefined || !Number.isFinite(tx.value)) return null;
  return toCentavos(tx.value);
}

export function getTransactionAbsCentavos(tx: Pick<Transaction, 'value_cents' | 'value' | 'schemaVersion'>): Centavos {
  const centavos = getTransactionCentavos(tx);
  return absCentavos(centavos ?? 0);
}

export function canonicalizeTransactionType(
  type: string | undefined,
): 'entrada' | 'saida' | 'transferencia' {
  if (isTransfer(type ?? '')) return 'transferencia';
  return isIncome(type ?? '') ? 'entrada' : 'saida';
}

export const SMS_PURCHASE_PREFIX = 'sms:';

/** Compra de cartão lançada pelo SMS, enquanto a linha da fatura não chega. */
export const isSmsPurchase = (tx: Pick<Transaction, 'fitId'>): boolean =>
  tx.fitId?.startsWith(SMS_PURCHASE_PREFIX) === true;

/**
 * Identifica a etiqueta de exibição para a origem da transação.
 */
export function getTransactionOriginLabel(tx: Pick<Transaction, 'source' | 'fitId'>): string {
  if (isSmsPurchase(tx)) return 'SMS';
  if (!tx.source || tx.source === 'manual') return 'Manual';
  const labels: Record<string, string> = {
    csv: 'CSV',
    ofx: 'OFX',
    pdf: 'PDF',
  };
  return labels[tx.source] ?? tx.source.toUpperCase();
}

/**
 * Retorna true se a transação foi importada (não manual).
 */
export function isImportedTransaction(tx: Partial<Pick<Transaction, 'source'>>): boolean {
  return tx.source === 'csv' || tx.source === 'ofx' || tx.source === 'pdf';
}

/**
 * Retorna true se a transação está explicitamente conciliada.
 */
export function isReconciledTransaction(tx: Pick<Transaction, 'reconciliationStatus'>): boolean {
  return tx.reconciliationStatus === 'reconciled';
}

/**
 * Retorna true se a transação foi importada mas ainda não foi conciliada.
 */
export function isImportedUnreconciledTransaction(tx: Pick<Transaction, 'source' | 'reconciliationStatus'>): boolean {
  return isImportedTransaction(tx) && !isReconciledTransaction(tx);
}
