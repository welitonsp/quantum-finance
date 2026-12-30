// src/features/transactions/transactionGroupUtils.ts
// Utilitários puros de agrupamento, formatação e parsing para TransactionsManager.
import type { Transaction } from '../../shared/types/transaction';
import { fromCentavos, toCentavos } from '../../shared/types/money';
import {
  getTransactionAbsCentavos,
  isIncome as checkIncome,
  isExpense as checkExpense,
  isCardPixBridge,
  isCardRefund,
  isInvestmentMovement,
  isTransfer,
} from '../../utils/transactionUtils';

// ─── Tipos exportados ─────────────────────────────────────────────────────────

export type TransactionTotalSource = Pick<Transaction, 'type' | 'value_cents' | 'value' | 'schemaVersion'>
  & Partial<Pick<Transaction, 'category' | 'description' | 'cardId' | 'paidInvoiceMonth' | 'source'>>;

export interface Group {
  key:           string;
  label:         string;
  items:         Transaction[];
  count:         number;
  totalInCents:  number;
  totalOutCents: number;
  /** Aplicações menos resgates de investimento (fora de entradas e saídas). */
  investedCents: number;
  netCents:      number;
}

// ─── Totais ───────────────────────────────────────────────────────────────────

export function calculateTransactionTotalsCents(transactions: TransactionTotalSource[]) {
  let totalInCents  = 0;
  let totalOutCents = 0;
  let investedCents = 0;

  transactions.forEach(tx => {
    const cents = getTransactionAbsCentavos(tx);
    // Aplicação e resgate: o dinheiro só muda de lugar, não é entrada nem saída.
    // Fica numa linha própria ("Investido"); o saldo continua sendo o do caixa.
    if (isInvestmentMovement({ type: tx.type, category: tx.category ?? '', description: tx.description ?? '' })) {
      if (checkExpense(tx.type)) investedCents += cents;
      else if (checkIncome(tx.type)) investedCents -= cents;
      return;
    }
    // Pix pago com o cartão: a compra está na fatura e o par da conta se anula.
    if (isCardPixBridge(tx)) return;
    // Estorno de cartão abate as saídas; transferência entre contas próprias não é nenhum dos dois.
    if (isCardRefund(tx))           totalOutCents -= cents;
    else if (checkIncome(tx.type))       totalInCents  += cents;
    else if (checkExpense(tx.type)) totalOutCents += cents;
  });

  // Lista só com estornos (um dia, um filtro): mostra o que voltou, sem saída negativa.
  if (totalOutCents < 0) {
    totalInCents -= totalOutCents;
    totalOutCents = 0;
  }

  return { totalInCents, totalOutCents, investedCents, netCents: totalInCents - totalOutCents - investedCents };
}

/**
 * O que aparece na lista e os totais ignoram de propósito: transferência entre
 * contas próprias e o par do Pix pago com o cartão. A tela avisa, para a conta
 * de quem soma a lista à mão fechar.
 */
export function notSummed(transactions: TransactionTotalSource[]) {
  const transfers = { count: 0, cents: 0 };
  const cardPix = { count: 0 };
  transactions.forEach(tx => {
    // Mesma ordem de calculateTransactionTotalsCents: investimento já tem linha própria.
    if (isTransfer(tx.type)) {
      transfers.count += 1;
      transfers.cents += getTransactionAbsCentavos(tx);
    } else if (
      !isInvestmentMovement({ type: tx.type, category: tx.category ?? '', description: tx.description ?? '' })
      && isCardPixBridge(tx)
    ) cardPix.count += 1;
  });
  return { transfers, cardPix };
}

export function calculateTransactionTotals(transactions: TransactionTotalSource[]) {
  const totals = calculateTransactionTotalsCents(transactions);

  return {
    totalIn:  fromCentavos(totals.totalInCents),
    totalOut: fromCentavos(totals.totalOutCents),
    net:      fromCentavos(totals.netCents),
  };
}

export function buildTransactionGroup(key: string, label: string, items: Transaction[]): Group {
  return {
    key,
    label,
    items,
    count: items.length,
    ...calculateTransactionTotalsCents(items),
  };
}

// ─── Formatadores de data ─────────────────────────────────────────────────────

export function getDateLabel(dateStr: string): string {
  if (!dateStr) return 'Sem Data';
  const today = new Date();
  const d     = new Date(dateStr + 'T12:00:00');
  const diff  = Math.round((today.getTime() - d.getTime()) / 86400000);
  if (diff ===  0) return 'Hoje';
  if (diff ===  1) return 'Ontem';
  if (diff === -1) return 'Amanhã';
  return d.toLocaleDateString('pt-BR', { weekday: 'short', day: '2-digit', month: 'short', year: 'numeric' });
}

/** «2026-11» → «novembro de 2026». */
export function getMonthLabel(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return 'Sem Data';
  return new Date(`${month}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

export function formatDateShort(dateStr: string | undefined): string {
  if (!dateStr) return '—';
  return new Date(dateStr + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
}

// ─── Parser BRL → centavos (strict) ──────────────────────────────────────────

export function parseBRLToCents(s: string): number | null {
  const cleaned = s.trim().replace(/^R\$\s*/, '').replace(/\s/g, '');
  if (!cleaned) return null;
  // Aceita: "50", "50,00", "1.234,56", "1.234" — rejeita "50abc", "-50", etc.
  if (!/^(\d{1,3}(\.\d{3})*(,\d{1,2})?|\d+(,\d{1,2})?)$/.test(cleaned)) return null;
  try {
    return toCentavos(cleaned);
  } catch {
    return null;
  }
}
