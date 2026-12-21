/**
 * cardStatement.ts — Extrato do cartão por fatura. Motor puro, sem React e sem I/O.
 *
 * Agrupa os lançamentos de um cartão nas faturas a que pertencem, com as mesmas
 * regras de `projectCardInvoices` (cardProjection.ts), para a tela do cartão
 * mostrar cada fatura com as compras, os pagamentos e a situação:
 *   - compra (saída com o cartão) entra na fatura da data da compra;
 *   - estorno/cashback só abate quando a descrição diz isso claramente;
 *   - pagamento (saída com `paidInvoiceMonth`) abate a fatura que quitou.
 *
 * Competência = mês de INÍCIO da janela da fatura (mesma convenção de
 * `invoiceCompetenciaForDate` e de `paidInvoiceMonth`). Centavos inteiros.
 */
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense, isIncome } from '../utils/transactionUtils';
import { closedInvoiceDueDate, invoiceCompetenciaForDate, isExplicitCardCreditLine } from './cardProjection';

/**
 * - aberta: fatura atual, ainda recebendo compras.
 * - futura: só parcelas que ainda vão cair.
 * - fechada: já fechou e ainda não venceu, sem pagamento ligado.
 * - paga: pagamentos ligados cobrem a fatura.
 * - parcial: há pagamento ligado, mas falta uma parte.
 * - sem-pagamento: já venceu e nenhum pagamento está ligado a ela no Quantum
 *   (pode ter sido paga fora do app; a tela diz isso, não afirma atraso).
 */
export type CardInvoiceStatus = 'aberta' | 'futura' | 'fechada' | 'paga' | 'parcial' | 'sem-pagamento';

export interface CardStatementInvoice {
  /** YYYY-MM, mês de início da janela. */
  competencia: string;
  /** Primeiro dia de compras desta fatura (YYYY-MM-DD). */
  startDateISO: string;
  /** Dia do fechamento (YYYY-MM-DD); compras neste dia já vão para a próxima. */
  closingDateISO: string;
  /** Vencimento (YYYY-MM-DD), ou null sem dia de vencimento válido. */
  dueDateISO: string | null;
  status: CardInvoiceStatus;
  chargesCents: Centavos;
  creditsCents: Centavos;
  paymentsCents: Centavos;
  /** max(0, compras − estornos − pagamentos). */
  netCents: Centavos;
  /** Compras e estornos da fatura, mais recentes primeiro. */
  purchases: Transaction[];
  /** Pagamentos ligados a esta fatura, mais recentes primeiro. */
  payments: Transaction[];
  /**
   * Fatura paga sem nenhuma compra lançada no Quantum ("fatura sem detalhe"):
   * o pagamento conta como gasto até as compras entrarem (lib/invoiceDetail.ts).
   */
  withoutDetail: boolean;
}

export interface CardStatementInput {
  cardId: string;
  closingDay: number;
  dueDay?: number;
  transactions: readonly Transaction[];
  /** Hoje, YYYY-MM-DD. */
  todayISO: string;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function clampedDate(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = Math.min(day, new Date(y, m, 0).getDate());
  return `${ym}-${String(d).padStart(2, '0')}`;
}

const isActive = (tx: Transaction) => tx.isDeleted !== true && !tx.deletedAt;
const dateOf = (tx: Transaction) => String(tx.date || tx.createdAt || '').slice(0, 10);
const byDateDesc = (a: Transaction, b: Transaction) => dateOf(b).localeCompare(dateOf(a));
const VALID_MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;

/** Uma compra de cartão é estorno (crédito) e não gasto? */
export function isCardCredit(tx: Transaction): boolean {
  return isIncome(tx.type) && tx.paidInvoiceMonth === undefined;
}

/** Faturas do cartão, da mais recente (ou futura) para a mais antiga. */
export function buildCardStatement(input: CardStatementInput): CardStatementInvoice[] {
  const { cardId, closingDay, dueDay, transactions, todayISO } = input;
  const today = todayISO.slice(0, 10);
  const current = invoiceCompetenciaForDate(today, closingDay);
  const validDue = dueDay !== undefined && Number.isInteger(dueDay) && dueDay >= 1 && dueDay <= 31;

  const buckets = new Map<string, { purchases: Transaction[]; payments: Transaction[]; charges: number; credits: number; paid: number }>();
  const bucket = (comp: string) => {
    let b = buckets.get(comp);
    if (!b) { b = { purchases: [], payments: [], charges: 0, credits: 0, paid: 0 }; buckets.set(comp, b); }
    return b;
  };

  for (const tx of transactions) {
    if (tx.cardId !== cardId || !isActive(tx)) continue;
    if (tx.paidInvoiceMonth !== undefined) {
      if (!VALID_MONTH.test(tx.paidInvoiceMonth)) continue;
      const b = bucket(tx.paidInvoiceMonth);
      b.payments.push(tx);
      b.paid += getTransactionAbsCentavos(tx);
      continue;
    }
    const date = dateOf(tx);
    if (!date) continue;
    if (isIncome(tx.type)) {
      if (!isExplicitCardCreditLine(tx.description)) continue;
      const b = bucket(invoiceCompetenciaForDate(date, closingDay));
      b.purchases.push(tx);
      b.credits += getTransactionAbsCentavos(tx);
      continue;
    }
    if (!isExpense(tx.type)) continue;
    const b = bucket(invoiceCompetenciaForDate(date, closingDay));
    b.purchases.push(tx);
    b.charges += getTransactionAbsCentavos(tx);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => b.localeCompare(a))
    .map(([competencia, b]): CardStatementInvoice => {
      const closingMonth = shiftMonth(competencia, 1);
      const closingDateISO = clampedDate(closingMonth, closingDay);
      const dueDateISO = validDue ? closedInvoiceDueDate(closingMonth, closingDay, dueDay as number) : null;
      const netCents = Math.max(0, b.charges - b.credits - b.paid);
      let status: CardInvoiceStatus;
      if (competencia > current) status = 'futura';
      else if (competencia === current) status = 'aberta';
      else if (netCents === 0) status = 'paga';
      else if (b.paid > 0) status = 'parcial';
      else status = dueDateISO !== null && today <= dueDateISO ? 'fechada' : 'sem-pagamento';
      return {
        competencia,
        startDateISO: clampedDate(competencia, closingDay),
        closingDateISO,
        dueDateISO,
        status,
        chargesCents: b.charges as Centavos,
        creditsCents: b.credits as Centavos,
        paymentsCents: b.paid as Centavos,
        netCents: netCents as Centavos,
        purchases: [...b.purchases].sort(byDateDesc),
        payments: [...b.payments].sort(byDateDesc),
        withoutDetail: b.paid > 0 && !b.purchases.some(tx => !isIncome(tx.type)),
      };
    });
}

/** Fatura que a tela abre primeiro: a aberta; sem ela, a mais recente que não é futura. */
export function defaultInvoice(invoices: readonly CardStatementInvoice[]): CardStatementInvoice | undefined {
  return invoices.find(i => i.status === 'aberta')
    ?? invoices.find(i => i.status !== 'futura')
    ?? invoices[invoices.length - 1];
}
