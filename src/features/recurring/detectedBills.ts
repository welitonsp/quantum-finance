// Contas que se repetem, achadas no histórico (Monarch e Copilot detectam as
// recorrências sozinhos e mostram um calendário do mês com o que já foi pago).
// Puro e só leitura: não cria despesa fixa nem lançamento. As despesas fixas
// do app lançam sozinhas todo mês; como os extratos importados já trazem estas
// contas, criar uma despesa fixa para elas lançaria cada conta em dobro.
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { fromCentavos, type Centavos } from '../../shared/types/money';
import { normalizeCategoryText } from '../../utils/aiCategorize';
import { getTransactionAbsCentavos, isExpense, isInvoicePayment, isTransfer } from '../../utils/transactionUtils';

export type BillStatus = 'paid' | 'due' | 'late';

export interface DetectedBill {
  key: string;
  /** Descrição como aparece no extrato, do pagamento mais recente. */
  name: string;
  /** Nome para a tela, sem os números do fim ("PIX QRS CLARO02 12" vira "PIX QRS CLARO"). */
  label: string;
  category: string;
  /** Dia do mês em que costuma sair (mediana; no mês curto, vale o último dia). */
  typicalDay: number;
  /** Valor típico (mediana dos últimos pagamentos). */
  typicalCents: number;
  /** Meses distintos com pagamento nos últimos 12. */
  months: number;
  lastDate: string;
  lastCents: number;
  status: BillStatus;
  /** Quando já foi paga neste mês: dia e valor. */
  paidDate?: string;
  paidCents?: number;
  /** Subiu mais de 10% em relação ao valor típico anterior (em %, arredondado). */
  increasePct?: number;
  /** Pagamento de fatura de cartão: Contas a pagar já mostra a fatura sozinha. */
  cardInvoice: boolean;
}

export interface DetectedBillsMonth {
  month: string;
  /** Data do lançamento mais recente: até onde os extratos chegaram. */
  coveredUntil: string;
  bills: DetectedBill[];
  typicalTotalCents: number;
  paidCount: number;
  paidCents: number;
  /** Típico das que ainda não saíram neste mês. */
  pendingCents: number;
}

type BillInput = Pick<Transaction, 'id' | 'description' | 'category' | 'type' | 'date' | 'value_cents' | 'value' | 'schemaVersion'> &
  Partial<Pick<Transaction, 'isDeleted' | 'deletedAt' | 'fromAccountId' | 'toAccountId' | 'installmentCount' | 'paidInvoiceMonth'>>;

/** Mínimo de meses com pagamento nos últimos 12. */
const MIN_MONTHS = 4;
/** Com tantos meses a repetição já está provada, mesmo que o dia varie (Pix). */
const PROVEN_MONTHS = 6;
/** Some se não aparece há mais de 2 meses (conta encerrada). */
const MAX_DAYS_SINCE_LAST = 62;
/** Mais de 1,5 pagamento por mês é compra frequente (mercado), não conta. */
const MAX_PER_MONTH = 1.5;
/** Folga depois do dia típico antes de dizer que a conta ainda não apareceu. */
const LATE_AFTER_DAYS = 5;
const INCREASE_THRESHOLD = 0.10;
/** Conta sai mais ou menos no mesmo dia: desvio mediano de até 5 dias. */
const MAX_DAY_SPREAD = 5;
/** "10/12" no fim da descrição é parcela de compra, que acaba: não é conta. */
const INSTALLMENT_MARK = /\b\d{1,2}\/\d{1,2}\s*$/;

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function daysBetween(fromIso: string, toIso: string): number {
  const a = Date.UTC(+fromIso.slice(0, 4), +fromIso.slice(5, 7) - 1, +fromIso.slice(8, 10));
  const b = Date.UTC(+toIso.slice(0, 4), +toIso.slice(5, 7) - 1, +toIso.slice(8, 10));
  return Math.round((b - a) / 86_400_000);
}

function monthsBefore(month: string, n: number): string {
  const y = +month.slice(0, 4);
  const m = +month.slice(5, 7) - 1 - n;
  const d = new Date(Date.UTC(y, m, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

/** Tira do fim os números de data, documento ou parcela que o banco põe. */
export function billLabel(description: string): string {
  const clean = description.trim().replace(/[\d/.*#\s-]+$/, '').trim();
  return clean || description.trim();
}

/** Último dia do mês (28 a 31). */
export function daysInMonth(month: string): number {
  return new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
}

/**
 * Acha as contas que se repetem e diz como está cada uma no mês de `today`.
 * Entram saídas (inclusive pagamento de fatura), fora transferências e
 * excluídos, agrupadas pela descrição sem números.
 */
export function detectRecurringBills(transactions: readonly BillInput[], today: string): DetectedBillsMonth {
  const month = today.slice(0, 7);
  const firstMonth = monthsBefore(month, 12);

  const groups = new Map<string, BillInput[]>();
  // Até onde os extratos foram importados: depois disso, "não apareceu" só
  // quer dizer que o extrato ainda não chegou.
  let coveredUntil = '';
  for (const tx of transactions) {
    if (tx.isDeleted || tx.deletedAt) continue;
    const date = (tx.date ?? '').slice(0, 10);
    if (date.length < 10 || date > today) continue;
    if (date > coveredUntil) coveredUntil = date;
    if (!isExpense(tx.type) || isTransfer(tx.type) || tx.fromAccountId || tx.toAccountId) continue;
    if (date.slice(0, 7) < firstMonth) continue;
    if ((tx.installmentCount ?? 0) > 1 || INSTALLMENT_MARK.test(tx.description ?? '')) continue;
    const key = normalizeCategoryText(tx.description ?? '');
    if (key.length < 3) continue;
    const list = groups.get(key) ?? [];
    list.push(tx);
    groups.set(key, list);
  }

  const bills: DetectedBill[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    const byMonth = new Map<string, BillInput[]>();
    for (const tx of list) {
      const m = tx.date.slice(0, 7);
      byMonth.set(m, [...(byMonth.get(m) ?? []), tx]);
    }
    const pastMonths = [...byMonth.keys()].filter(m => m < month);
    const months = byMonth.size;
    if (months < MIN_MONTHS || pastMonths.length < MIN_MONTHS - 1) continue;
    if (list.length / months > MAX_PER_MONTH) continue;
    const last = list[list.length - 1]!;
    if (daysBetween(last.date.slice(0, 10), today) > MAX_DAYS_SINCE_LAST) continue;

    // Um valor por mês (o maior), para o mês com dois lançamentos não puxar a mediana.
    const monthly = [...byMonth.entries()].map(([m, txs]) => {
      const top = txs.reduce((best, tx) => (getTransactionAbsCentavos(tx) > getTransactionAbsCentavos(best) ? tx : best));
      return { m, tx: top, cents: getTransactionAbsCentavos(top) as number, day: +top.date.slice(8, 10) };
    });
    const past = monthly.filter(x => x.m < month);
    const recent = past.slice(-3);
    const typicalCents = median(recent.map(x => x.cents));
    const days = past.map(x => x.day);
    const typicalDay = median(days);
    if (months < PROVEN_MONTHS && median(days.map(d => Math.abs(d - typicalDay))) > MAX_DAY_SPREAD) continue;
    const paid = monthly.find(x => x.m === month);
    const lastCents = getTransactionAbsCentavos(last) as number;

    const dueDay = Math.min(typicalDay, daysInMonth(month));
    const lateFrom = `${month}-${String(Math.min(dueDay + LATE_AFTER_DAYS, daysInMonth(month))).padStart(2, '0')}`;
    const status: BillStatus = paid ? 'paid' : coveredUntil > lateFrom ? 'late' : 'due';

    const previous = past.slice(-4, -1);
    const base = previous.length >= 2 ? median(previous.map(x => x.cents)) : 0;
    const newest = paid ?? past[past.length - 1]!;
    const increase = base > 0 ? (newest.cents - base) / base : 0;

    bills.push({
      key,
      name: (last.description ?? '').trim(),
      label: billLabel(last.description ?? ''),
      cardInvoice: isInvoicePayment(last),
      category: (last.category ?? '').trim() || 'Diversos',
      typicalDay,
      typicalCents,
      months,
      lastDate: last.date.slice(0, 10),
      lastCents,
      status,
      ...(paid ? { paidDate: paid.tx.date.slice(0, 10), paidCents: paid.cents } : {}),
      ...(increase > INCREASE_THRESHOLD ? { increasePct: Math.round(increase * 100) } : {}),
    });
  }

  bills.sort((a, b) => a.typicalDay - b.typicalDay || b.typicalCents - a.typicalCents || a.key.localeCompare(b.key));

  let typicalTotalCents = 0;
  let paidCount = 0;
  let paidCents = 0;
  let pendingCents = 0;
  for (const bill of bills) {
    typicalTotalCents += bill.typicalCents;
    if (bill.status === 'paid') {
      paidCount += 1;
      paidCents += bill.paidCents ?? 0;
    } else {
      pendingCents += bill.typicalCents;
    }
  }

  return { month, coveredUntil, bills, typicalTotalCents, paidCount, paidCents, pendingCents };
}

// ─── Levar para Contas a pagar ──────────────────────────────────────────────

type TaskLike = Pick<RecurringTask, 'description'> & Partial<Pick<RecurringTask, 'active'>>;

/** Já existe uma conta ou despesa fixa ativa com o mesmo nome (sem os números). */
export function isBillTracked(bill: Pick<DetectedBill, 'key' | 'label'>, tasks: readonly TaskLike[]): boolean {
  const label = normalizeCategoryText(bill.label);
  return tasks.some(task => {
    if (task.active === false) return false;
    const name = normalizeCategoryText(task.description ?? '');
    return name !== '' && (name === bill.key || name === label);
  });
}

/**
 * Conta de Contas a pagar para uma conta achada: todo mês, no dia típico, com
 * o valor típico, sem lançar sozinha (o dono confirma cada pagamento, e o
 * pagamento pode ligar o lançamento que já veio do extrato). Se já saiu neste
 * mês, começa no próximo, para não aparecer de novo como a pagar.
 */
export function billToTask(bill: DetectedBill, today: string): Omit<RecurringTask, 'id'> {
  const month = bill.status === 'paid' ? monthsBefore(today.slice(0, 7), -1) : today.slice(0, 7);
  const day = Math.min(bill.typicalDay, daysInMonth(month));
  return {
    description: bill.label,
    value: fromCentavos(bill.typicalCents as Centavos),
    category: bill.category,
    type: 'saida',
    frequency: 'mensal',
    dueDay: Math.max(1, Math.min(31, bill.typicalDay)),
    startDate: `${month}-${String(day).padStart(2, '0')}`,
    accountId: null,
    cardId: null,
    autoPost: false,
    active: true,
  };
}
