// Contas que se repetem, achadas no histórico (Monarch e Copilot detectam as
// recorrências sozinhos e mostram um calendário do mês com o que já foi pago).
// Puro e só leitura: não cria despesa fixa nem lançamento. As despesas fixas
// do app lançam sozinhas todo mês; como os extratos importados já trazem estas
// contas, criar uma despesa fixa para elas lançaria cada conta em dobro.
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { recurringCents } from '../../lib/recurringSummary';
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
  /** Valor parecido nos últimos pagamentos: cara de conta, não de gasto que varia. */
  steady: boolean;
  /** Conta de onde saiu o último pagamento. */
  accountId?: string;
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
  Partial<Pick<Transaction, 'isDeleted' | 'deletedAt' | 'accountId' | 'fromAccountId' | 'toAccountId' | 'installmentCount' | 'paidInvoiceMonth'>>;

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
/** Desvio mediano dos três últimos pagamentos, sobre o valor típico: um mês fora da curva não conta. */
const STEADY_SPREAD = 0.15;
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
    const middleDay = median(days);
    if (months < PROVEN_MONTHS && median(days.map(d => Math.abs(d - middleDay))) > MAX_DAY_SPREAD) continue;
    // O vencimento pode ter mudado durante o ano: vale o dos últimos meses, como o valor.
    const typicalDay = median(recent.map(x => x.day));
    const paid = monthly.find(x => x.m === month);
    const lastCents = getTransactionAbsCentavos(last) as number;

    const dueDay = Math.min(typicalDay, daysInMonth(month));
    const lateFrom = `${month}-${String(Math.min(dueDay + LATE_AFTER_DAYS, daysInMonth(month))).padStart(2, '0')}`;
    const status: BillStatus = paid ? 'paid' : coveredUntil > lateFrom ? 'late' : 'due';

    const previous = past.slice(-4, -1);
    const base = previous.length >= 2 ? median(previous.map(x => x.cents)) : 0;
    const newest = paid ?? past[past.length - 1]!;
    const latest = monthly.slice(-3).map(x => x.cents);
    const latestMiddle = median(latest);
    const steady = median(latest.map(c => Math.abs(c - latestMiddle))) <= latestMiddle * STEADY_SPREAD;
    const increase = base > 0 ? (newest.cents - base) / base : 0;

    bills.push({
      key,
      name: (last.description ?? '').trim(),
      label: billLabel(last.description ?? ''),
      cardInvoice: isInvoicePayment(last),
      steady,
      ...(last.accountId ? { accountId: last.accountId } : {}),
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

type TaskLike = Pick<RecurringTask, 'description'>
  & Partial<Pick<RecurringTask, 'active' | 'type' | 'category' | 'frequency' | 'startDate' | 'endDate' | 'value' | 'value_cents'>>;

/** Palavras que o banco põe antes do nome: Pix, QR Code, débito automático. */
const BANK_WORDS = new Set(['pix', 'qrs', 'qr', 'code', 'transf', 'da', 'deb', 'aut', 'debito', 'automatico', 'pag', 'pagto', 'pgto', 'pagamento', 'boleto', 'conta', 'fatura', 'int', 'enviado']);

const words = (text: string) => normalizeCategoryText(text.normalize('NFD').replace(/[\u0300-\u036f]/g, '')).split(/\s+/).filter(Boolean);

/** Nome para a pessoa ler: "PIX QRS CLARO02 12" vira "Claro". */
export function billName(label: string): string {
  const parts = label.trim().split(/\s+/);
  while (parts.length > 1 && BANK_WORDS.has(words(parts[0]!)[0] ?? '')) parts.shift();
  return parts.map(p => p.charAt(0).toUpperCase() + p.slice(1).toLowerCase()).join(' ');
}

type TrackableBill = Pick<DetectedBill, 'key' | 'label'> & Partial<Pick<DetectedBill, 'category' | 'typicalCents' | 'lastCents' | 'lastDate'>>;

/** Conta mensal de saída que ainda valia no último pagamento achado (a que não repete começa e acaba no mesmo dia). */
const isLiveMonthly = (bill: TrackableBill, task: TaskLike) =>
  task.type !== 'entrada' && task.type !== 'receita' && task.frequency !== 'anual'
  && !(task.endDate && task.endDate === task.startDate)
  && !(task.endDate && bill.lastDate && task.endDate < bill.lastDate);

function sameName(bill: TrackableBill, task: TaskLike): boolean {
  const name = normalizeCategoryText(task.description ?? '');
  if (name !== '' && (name === bill.key || name === normalizeCategoryText(bill.label))) return true;
  const nameWords = words(billName(bill.label));
  const taskWords = new Set(words(task.description ?? ''));
  return isLiveMonthly(bill, task) && nameWords.join('').length >= 4 && nameWords.every(w => taskWords.has(w));
}

function sameCategoryAndValue(bill: TrackableBill, task: TaskLike): boolean {
  if (!isLiveMonthly(bill, task) || !bill.category || bill.category === 'Diversos' || task.category !== bill.category) return false;
  if (task.value === undefined) return false;
  const cents: number = recurringCents({ value: task.value, ...(task.value_cents !== undefined ? { value_cents: task.value_cents } : {}) });
  return cents > 0 && (cents === bill.typicalCents || cents === bill.lastCents);
}

/**
 * A conta ativa que já cobre cada uma das achadas no extrato (chave da achada → conta).
 * Vale o nome igual ou contido no cadastrado ("Claro" em "Combo Claro") e, para as que
 * sobram, a mesma categoria com exatamente o mesmo valor ("Escola" paga a "PIX QRS
 * FULANO"). Pelo valor, cada conta cadastrada cobre uma só: duas escolas de mesmo preço
 * são duas contas.
 */
export function trackedBills<T extends TaskLike>(bills: readonly TrackableBill[], tasks: readonly T[]): Map<string, T> {
  const active = tasks.filter(task => task.active !== false);
  const found = new Map<string, T>();
  for (const bill of bills) {
    const task = active.find(t => sameName(bill, t));
    if (task) found.set(bill.key, task);
  }
  const used = new Set(found.values());
  for (const bill of bills) {
    if (found.has(bill.key)) continue;
    const task = active.find(t => !used.has(t) && sameCategoryAndValue(bill, t));
    if (task) { found.set(bill.key, task); used.add(task); }
  }
  return found;
}

/** Já existe uma conta ou despesa fixa ativa para esta conta achada, vista sozinha. */
export const isBillTracked = (bill: TrackableBill, tasks: readonly TaskLike[]): boolean => trackedBills([bill], tasks).has(bill.key);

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
    // O banco exige o mesmo dia no começo e no vencimento (`recurring_valid_period`):
    // dia 31 que começa em fevereiro vira dia 28, antes do vencimento e nunca depois.
    dueDay: day,
    startDate: `${month}-${String(day).padStart(2, '0')}`,
    accountId: bill.accountId ?? null,
    cardId: null,
    autoPost: false,
    active: true,
  };
}

/**
 * Pagamentos antigos, no extrato, das contas que a pessoa cadastrou. Toda estimativa que
 * soma «média do que costuma sair» com as contas cadastradas precisa tirar estes da média,
 * ou cobra a mesma conta duas vezes.
 */
export function registeredBillPayments(
  transactions: readonly Transaction[],
  tasks: readonly RecurringTask[],
  today: string,
): (tx: Pick<Transaction, 'description' | 'type'>) => boolean {
  const expenses = tasks.filter(task => task.active !== false && task.type !== 'entrada' && task.type !== 'receita');
  if (expenses.length === 0) return () => false;
  const keys = trackedBills(detectRecurringBills(transactions, today).bills, expenses);
  return tx => keys.size > 0 && isExpense(tx.type) && keys.has(normalizeCategoryText(tx.description ?? ''));
}
