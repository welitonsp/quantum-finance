// Gastos que não vêm todo mês: picos acima do normal de cada categoria nos
// últimos 12 meses fechados, e quanto separar por mês para cobri-los. Ideia
// das despesas não mensais do YNAB e do grupo "não mensal" do orçamento
// flexível do Monarch, montada sozinha a partir do histórico. Pura, em
// centavos inteiros; a tela só lê.
import type { Transaction } from '../../../shared/types/transaction';
import { budgetFlowDirection, isCardRefund } from '../../../utils/transactionUtils';

/** Meses fechados olhados para trás. */
export const NON_MONTHLY_WINDOW = 12;
/** Mínimo de meses com lançamentos na janela para a conta valer. */
export const NON_MONTHLY_MIN_MONTHS = 6;
/** Um mês é pico quando passa disso em relação ao normal (mediana)... */
const SPIKE_RATIO_TENTHS = 15; // 1,5×
/** ...e o que passou é pelo menos isso. */
const MIN_SPIKE_CENTS = 15_000;
/** A reserva sobe para o múltiplo de R$ 10 seguinte. */
const ROUND_TO_CENTS = 1_000;
/** Janela dos meses mais recentes usada para separar gasto novo de gasto de época. */
const RECENT_MONTHS = 4;
/** Quantos meses à frente mostrar. */
const UPCOMING_MONTHS = 3;

export interface Spike {
  month: string;
  /** Quanto o mês passou do normal da categoria. */
  extraCents: number;
}

export interface NonMonthlyItem {
  category: string;
  /** Gasto normal de um mês (mediana da janela, meses sem gasto contam zero). */
  normalCents: number;
  spikes: Spike[];
  extraCents: number;
}

export interface UpcomingMonth {
  /** Mês que vem (AAAA-MM). */
  month: string;
  /** O mesmo mês um ano antes, de onde sai a estimativa. */
  basedOn: string;
  extraCents: number;
  categories: string[];
}

export interface NonMonthlyResult {
  /** Meses fechados usados, do mais antigo ao mais novo. */
  window: string[];
  items: NonMonthlyItem[];
  /** Soma dos picos na janela. */
  extraCents: number;
  /** Quanto separar por mês para cobrir os picos de um ano. */
  monthlyReserveCents: number;
  upcoming: UpcomingMonth[];
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function isLive(tx: Transaction): boolean {
  return tx.isDeleted !== true && (tx.deletedAt === undefined || tx.deletedAt === null);
}

function normCat(cat: string): string {
  return cat.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function isInvoiceCategory(key: string): boolean {
  return key === 'pagamento de fatura' || key === 'fatura do cartao' || key === 'fatura de cartao';
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid] ?? 0
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/**
 * Picos dos últimos {@link NON_MONTHLY_WINDOW} meses fechados antes de
 * `todayISO`. Devolve null quando há menos de {@link NON_MONTHLY_MIN_MONTHS}
 * meses com lançamentos. Gasto = mesma regra do orçamento; pagamento de
 * fatura sem compras lançadas fica de fora (não é um gasto de época).
 */
export function buildNonMonthly(transactions: readonly Transaction[], todayISO: string): NonMonthlyResult | null {
  const currentMonth = todayISO.slice(0, 7);
  const window = Array.from({ length: NON_MONTHLY_WINDOW }, (_, i) => shiftMonth(currentMonth, i - NON_MONTHLY_WINDOW));
  const windowSet = new Set(window);
  const monthsWithData = new Set<string>();
  const byCategory = new Map<string, { name: string; byMonth: Map<string, number> }>();

  for (const tx of transactions) {
    if (!isLive(tx)) continue;
    const date = (tx.date ?? '').slice(0, 10);
    const month = date.slice(0, 7);
    if (!windowSet.has(month)) continue;
    const direction = budgetFlowDirection(tx);
    if (direction === null) continue;
    const v = tx.value_cents;
    const cents = typeof v === 'number' && Number.isSafeInteger(v) ? Math.abs(v) : 0;
    if (cents === 0) continue;
    monthsWithData.add(month);
    if (direction !== 'expense') continue;
    const name = (tx.category ?? '').trim() || 'Outros';
    const key = normCat(name);
    if (isInvoiceCategory(key) || tx.invoiceWithoutDetail === true) continue;
    let entry = byCategory.get(key);
    if (!entry) { entry = { name, byMonth: new Map() }; byCategory.set(key, entry); }
    entry.byMonth.set(month, (entry.byMonth.get(month) ?? 0) + (isCardRefund(tx) ? -cents : cents));
  }

  if (monthsWithData.size < NON_MONTHLY_MIN_MONTHS) return null;
  // Só os meses com lançamentos contam: um mês sem extrato não é "gasto zero".
  const counted = window.filter(m => monthsWithData.has(m));

  const items: NonMonthlyItem[] = [];
  for (const { name, byMonth } of byCategory.values()) {
    const values = counted.map(m => byMonth.get(m) ?? 0);
    const normalCents = median(values);
    const spikes: Spike[] = [];
    for (const m of counted) {
      const total = byMonth.get(m) ?? 0;
      const extra = total - normalCents;
      if (extra >= MIN_SPIKE_CENTS && total * 10 >= normalCents * SPIKE_RATIO_TENTHS) {
        spikes.push({ month: m, extraCents: extra });
      }
    }
    // Pico em mais da metade dos meses é gasto do dia a dia, não de época.
    if (spikes.length === 0 || spikes.length * 2 > counted.length) continue;
    // Vários picos só nos meses mais recentes: é um gasto que começou agora
    // (por exemplo, compras do cartão que passaram a ser lançadas), não de época.
    const recent = new Set(counted.slice(-RECENT_MONTHS));
    if (spikes.length >= 2 && spikes.every(sp => recent.has(sp.month))) continue;
    items.push({ category: name, normalCents, spikes, extraCents: spikes.reduce((s, x) => s + x.extraCents, 0) });
  }
  items.sort((a, b) => b.extraCents - a.extraCents || a.category.localeCompare(b.category, 'pt-BR'));

  const extraCents = items.reduce((s, i) => s + i.extraCents, 0);
  // Picos de um ano inteiro, mesmo quando a janela tem menos meses com extrato.
  const yearlyCents = Math.round((extraCents * NON_MONTHLY_WINDOW) / counted.length);
  const monthlyReserveCents = Math.ceil(yearlyCents / NON_MONTHLY_WINDOW / ROUND_TO_CENTS) * ROUND_TO_CENTS;

  const upcoming: UpcomingMonth[] = [];
  for (let i = 0; i < UPCOMING_MONTHS; i += 1) {
    const month = shiftMonth(currentMonth, i);
    const basedOn = shiftMonth(month, -12);
    if (!monthsWithData.has(basedOn)) continue;
    const hits = items
      .map(item => ({ category: item.category, extra: item.spikes.find(s => s.month === basedOn)?.extraCents ?? 0 }))
      .filter(h => h.extra > 0)
      .sort((a, b) => b.extra - a.extra);
    if (hits.length === 0) continue;
    upcoming.push({
      month,
      basedOn,
      extraCents: hits.reduce((s, h) => s + h.extra, 0),
      categories: hits.map(h => h.category),
    });
  }

  return { window: counted, items, extraCents, monthlyReserveCents, upcoming };
}
