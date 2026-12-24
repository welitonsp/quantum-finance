// Retrospectiva do ano e fechamento do mês, no estilo do "Month and year in
// review" do Copilot e do relatório mensal do Monarch: quanto entrou e saiu,
// os meses no vermelho, para onde foi o dinheiro e o que mudou em relação a
// um período de comparação. Puro e em centavos inteiros: a tela só lê.
import type { Transaction } from '../../../shared/types/transaction';
import { budgetFlowDirection, isCardRefund } from '../../../utils/transactionUtils';

export const MONTH_NAMES = [
  'janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho',
  'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro',
] as const;

/** Meses fechados antes do mês escolhido usados como média no fechamento. */
export const MONTH_REVIEW_LOOKBACK = 3;
/** Quantos gastos grandes mostrar. */
const BIGGEST_COUNT = 5;
/** Quantas categorias em "mais subiu" e "mais caiu". */
const CHANGES_COUNT = 3;
/** Mudança menor que isso (em centavos) não entra em "o que mais mudou". */
const MIN_CHANGE_CENTS = 5_000;

export type MonthStatus = 'closed' | 'open' | 'empty';

export interface MonthRow {
  month: string;
  status: MonthStatus;
  incomeCents: number;
  expenseCents: number;
  /** Entrou − saiu (negativo = mês no vermelho). */
  balanceCents: number;
}

export interface CategoryRow {
  category: string;
  cents: number;
  /** Fatia do total de saídas, em décimos de ponto percentual (123 = 12,3%). */
  shareTenths: number;
  /** Mesmo valor no período de comparação; null quando não há comparação. */
  compareCents: number | null;
  deltaCents: number | null;
  /** Pagamento de fatura sem as compras do cartão lançadas. */
  invoiceWithoutDetail: boolean;
}

export interface BigExpense {
  id: string;
  date: string;
  description: string;
  category: string;
  cents: number;
}

export interface PeriodReview {
  kind: 'year' | 'month';
  /** Ano (AAAA) ou mês (AAAA-MM). */
  period: string;
  /** Meses que entram nas somas, do mais antigo ao mais novo. */
  months: string[];
  /** Todos os meses do período, com a situação de cada um (só no ano). */
  monthRows: MonthRow[];
  incomeCents: number;
  expenseCents: number;
  balanceCents: number;
  /** Quanto sobrou da renda, em décimos de ponto percentual; null sem renda. */
  savingsTenths: number | null;
  monthsInRed: number;
  /** Comparação: mesmos meses do ano anterior, ou média dos meses antes. */
  compare: {
    kind: 'previousYear' | 'average';
    months: string[];
    incomeCents: number;
    expenseCents: number;
    balanceCents: number;
  } | null;
  categories: CategoryRow[];
  grew: CategoryRow[];
  dropped: CategoryRow[];
  biggest: BigExpense[];
  bestMonth: MonthRow | null;
  worstMonth: MonthRow | null;
  /** Data (AAAA-MM-DD) do lançamento mais recente, até hoje. */
  lastEntryDate: string | null;
}

interface Row {
  id: string;
  date: string;
  month: string;
  direction: 'income' | 'expense';
  cents: number;
  category: string;
  description: string;
  invoiceWithoutDetail: boolean;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthName(month: string): string {
  const m = Number(month.slice(5, 7));
  return MONTH_NAMES[m - 1] ?? month;
}

function isLive(tx: Transaction): boolean {
  return tx.isDeleted !== true && (tx.deletedAt === undefined || tx.deletedAt === null);
}

function centsOf(tx: Transaction): number {
  const v = tx.value_cents;
  return typeof v === 'number' && Number.isSafeInteger(v) ? Math.abs(v) * (isCardRefund(tx) ? -1 : 1) : 0;
}

function normCat(cat: string): string {
  return cat
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function isInvoiceCategory(cat: string): boolean {
  const n = normCat(cat);
  return n === 'pagamento de fatura' || n === 'fatura do cartao' || n === 'fatura de cartao';
}

/** Lançamentos de receita e de consumo até hoje, pela mesma regra do orçamento. */
function toRows(transactions: readonly Transaction[], today: string): Row[] {
  const rows: Row[] = [];
  for (const tx of transactions) {
    if (!isLive(tx)) continue;
    const date = (tx.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || date > today) continue;
    const direction = budgetFlowDirection(tx);
    if (direction === null) continue;
    const cents = centsOf(tx);
    if (cents === 0) continue;
    const category = (tx.category ?? '').trim() || 'Outros';
    rows.push({
      id: tx.id ?? `${date}-${rows.length}`,
      date,
      month: date.slice(0, 7),
      direction,
      cents,
      category,
      description: (tx.description ?? '').trim() || category,
      invoiceWithoutDetail: direction === 'expense' && (tx.invoiceWithoutDetail === true || isInvoiceCategory(category)),
    });
  }
  return rows;
}

function sumMonths(rows: readonly Row[], months: ReadonlySet<string>) {
  let incomeCents = 0;
  let expenseCents = 0;
  const byCategory = new Map<string, { name: string; cents: number; invoice: boolean }>();
  for (const r of rows) {
    if (!months.has(r.month)) continue;
    if (r.direction === 'income') { incomeCents += r.cents; continue; }
    expenseCents += r.cents;
    const key = normCat(r.category);
    const cur = byCategory.get(key);
    if (cur) {
      cur.cents += r.cents;
      cur.invoice = cur.invoice || r.invoiceWithoutDetail;
    } else {
      byCategory.set(key, { name: r.category, cents: r.cents, invoice: r.invoiceWithoutDetail });
    }
  }
  return { incomeCents, expenseCents, byCategory };
}

function tenths(part: number, whole: number): number | null {
  if (whole <= 0) return null;
  return Math.round((part * 1000) / whole);
}

/** Divide em partes inteiras sem perder centavos (arredonda para o mais próximo). */
function average(total: number, n: number): number {
  return n > 0 ? Math.round(total / n) : 0;
}

function monthsWithData(rows: readonly Row[]): Set<string> {
  return new Set(rows.map(r => r.month));
}

function buildCategories(
  current: Map<string, { name: string; cents: number; invoice: boolean }>,
  totalCents: number,
  compare: Map<string, { name: string; cents: number; invoice: boolean }> | null,
  compareDivisor: number,
): CategoryRow[] {
  const keys = new Set([...current.keys(), ...(compare ? compare.keys() : [])]);
  const rows: CategoryRow[] = [];
  for (const key of keys) {
    const cur = current.get(key);
    const prev = compare?.get(key);
    const cents = cur?.cents ?? 0;
    const compareCents = compare ? average(prev?.cents ?? 0, compareDivisor) : null;
    rows.push({
      category: cur?.name ?? prev?.name ?? key,
      cents,
      shareTenths: tenths(cents, totalCents) ?? 0,
      compareCents,
      deltaCents: compareCents === null ? null : cents - compareCents,
      invoiceWithoutDetail: (cur?.invoice ?? false) || (prev?.invoice ?? false),
    });
  }
  return rows.sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category, 'pt-BR'));
}

function changes(categories: readonly CategoryRow[]) {
  const withDelta = categories.filter(c => c.deltaCents !== null && !c.invoiceWithoutDetail);
  const grew = withDelta
    .filter(c => (c.deltaCents ?? 0) >= MIN_CHANGE_CENTS)
    .sort((a, b) => (b.deltaCents ?? 0) - (a.deltaCents ?? 0))
    .slice(0, CHANGES_COUNT);
  const dropped = withDelta
    .filter(c => (c.deltaCents ?? 0) <= -MIN_CHANGE_CENTS)
    .sort((a, b) => (a.deltaCents ?? 0) - (b.deltaCents ?? 0))
    .slice(0, CHANGES_COUNT);
  return { grew, dropped };
}

function biggestOf(rows: readonly Row[], months: ReadonlySet<string>): BigExpense[] {
  return rows
    .filter(r => r.direction === 'expense' && r.cents > 0 && months.has(r.month) && !r.invoiceWithoutDetail)
    .sort((a, b) => b.cents - a.cents || a.date.localeCompare(b.date))
    .slice(0, BIGGEST_COUNT)
    .map(r => ({ id: r.id, date: r.date, description: r.description, category: r.category, cents: r.cents }));
}

function lastDate(rows: readonly Row[]): string | null {
  let last: string | null = null;
  for (const r of rows) if (!last || r.date > last) last = r.date;
  return last;
}

/** Anos com pelo menos um mês fechado e com lançamentos, do mais novo ao mais antigo. */
export function reviewYears(transactions: readonly Transaction[], today: string): string[] {
  const currentMonth = today.slice(0, 7);
  const years = new Set<string>();
  for (const m of monthsWithData(toRows(transactions, today))) {
    if (m < currentMonth) years.add(m.slice(0, 4));
  }
  return [...years].sort().reverse();
}

/** Meses fechados e com lançamentos de um ano, do mais novo ao mais antigo. */
export function reviewMonths(transactions: readonly Transaction[], year: string, today: string): string[] {
  const currentMonth = today.slice(0, 7);
  return [...monthsWithData(toRows(transactions, today))]
    .filter(m => m.startsWith(`${year}-`) && m < currentMonth)
    .sort()
    .reverse();
}

/**
 * Retrospectiva de um ano (AAAA). Entram nas somas só os meses já fechados
 * (antes do mês de hoje) que têm lançamentos. A comparação usa os mesmos
 * meses do ano anterior, quando todos eles têm lançamentos.
 */
export function buildYearReview(transactions: readonly Transaction[], year: string, today: string): PeriodReview {
  const rows = toRows(transactions, today);
  const withData = monthsWithData(rows);
  const currentMonth = today.slice(0, 7);

  const monthRows: MonthRow[] = [];
  for (let i = 1; i <= 12; i += 1) {
    const month = `${year}-${String(i).padStart(2, '0')}`;
    if (month > currentMonth) break;
    const status: MonthStatus = month === currentMonth ? 'open' : withData.has(month) ? 'closed' : 'empty';
    const { incomeCents, expenseCents } = sumMonths(rows, new Set([month]));
    monthRows.push({ month, status, incomeCents, expenseCents, balanceCents: incomeCents - expenseCents });
  }

  const closed = monthRows.filter(r => r.status === 'closed');
  const months = closed.map(r => r.month);
  const current = sumMonths(rows, new Set(months));

  const prevMonths = months.map(m => shiftMonth(m, -12));
  const hasCompare = prevMonths.length > 0 && prevMonths.every(m => withData.has(m));
  const prev = hasCompare ? sumMonths(rows, new Set(prevMonths)) : null;

  const categories = buildCategories(current.byCategory, current.expenseCents, prev?.byCategory ?? null, 1);
  const { grew, dropped } = changes(categories);
  const byBalance = [...closed].sort((a, b) => b.balanceCents - a.balanceCents);
  const balanceCents = current.incomeCents - current.expenseCents;

  return {
    kind: 'year',
    period: year,
    months,
    monthRows,
    incomeCents: current.incomeCents,
    expenseCents: current.expenseCents,
    balanceCents,
    savingsTenths: tenths(balanceCents, current.incomeCents),
    monthsInRed: closed.filter(r => r.balanceCents < 0).length,
    compare: prev ? {
      kind: 'previousYear',
      months: prevMonths,
      incomeCents: prev.incomeCents,
      expenseCents: prev.expenseCents,
      balanceCents: prev.incomeCents - prev.expenseCents,
    } : null,
    categories,
    grew,
    dropped,
    biggest: biggestOf(rows, new Set(months)),
    bestMonth: byBalance[0] ?? null,
    worstMonth: byBalance.length > 1 ? byBalance[byBalance.length - 1] ?? null : null,
    lastEntryDate: lastDate(rows),
  };
}

/**
 * Fechamento de um mês (AAAA-MM): somas do mês e comparação com a média dos
 * meses antes dele que têm lançamentos (até {@link MONTH_REVIEW_LOOKBACK}).
 */
export function buildMonthReview(transactions: readonly Transaction[], month: string, today: string): PeriodReview {
  const rows = toRows(transactions, today);
  const withData = monthsWithData(rows);
  const current = sumMonths(rows, new Set([month]));
  const status: MonthStatus = month >= today.slice(0, 7) ? 'open' : withData.has(month) ? 'closed' : 'empty';

  const prevMonths = Array.from({ length: MONTH_REVIEW_LOOKBACK }, (_, i) => shiftMonth(month, i - MONTH_REVIEW_LOOKBACK))
    .filter(m => withData.has(m));
  const prev = prevMonths.length > 0 ? sumMonths(rows, new Set(prevMonths)) : null;
  const n = prevMonths.length;

  const categories = buildCategories(current.byCategory, current.expenseCents, prev?.byCategory ?? null, n);
  const { grew, dropped } = changes(categories);
  const balanceCents = current.incomeCents - current.expenseCents;
  const row: MonthRow = { month, status, incomeCents: current.incomeCents, expenseCents: current.expenseCents, balanceCents };

  return {
    kind: 'month',
    period: month,
    months: status === 'empty' ? [] : [month],
    monthRows: [row],
    incomeCents: current.incomeCents,
    expenseCents: current.expenseCents,
    balanceCents,
    savingsTenths: tenths(balanceCents, current.incomeCents),
    monthsInRed: balanceCents < 0 && status === 'closed' ? 1 : 0,
    compare: prev ? {
      kind: 'average',
      months: prevMonths,
      incomeCents: average(prev.incomeCents, n),
      expenseCents: average(prev.expenseCents, n),
      balanceCents: average(prev.incomeCents, n) - average(prev.expenseCents, n),
    } : null,
    categories,
    grew,
    dropped,
    biggest: biggestOf(rows, new Set([month])),
    bestMonth: null,
    worstMonth: null,
    lastEntryDate: lastDate(rows),
  };
}
