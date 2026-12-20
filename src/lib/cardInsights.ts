/**
 * cardInsights.ts — Gestão do cartão: raio-X da fatura por categoria (lote A)
 * e limite e datas (lote B). Motor puro, centavos inteiros.
 *
 * Ideias de concorrentes: gasto por categoria com % e toque para ver as compras
 * (Mobills, Monarch, YNAB), "Maiores gastos" e comparação com o mês anterior
 * (Itaú Controle de Gastos), mês atual x média (Monarch), cores de uso do
 * limite verde/amarelo/vermelho (Copilot) e melhor dia de compra = dia do
 * fechamento (Nubank).
 */
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isIncome } from '../utils/transactionUtils';
import type { CardStatementInvoice } from './cardStatement';
import { closedInvoiceDueDate, invoiceCompetenciaForDate } from './cardProjection';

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

/** Dias corridos de `from` até `to` (datas AAAA-MM-DD, sem fuso). */
export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.UTC(Number(fromISO.slice(0, 4)), Number(fromISO.slice(5, 7)) - 1, Number(fromISO.slice(8, 10)));
  const b = Date.UTC(Number(toISO.slice(0, 4)), Number(toISO.slice(5, 7)) - 1, Number(toISO.slice(8, 10)));
  return Math.round((b - a) / 86400000);
}

// ─── Lote A: raio-X da fatura ────────────────────────────────────────────────

export interface CategoryLine {
  category: string;
  /** Compras menos estornos da categoria nesta fatura. */
  cents: number;
  /** Parte da fatura, 0–100 (inteiro). */
  sharePct: number;
  /** Quantas compras (sem contar estornos). */
  count: number;
  /** Mesma categoria na fatura anterior; null sem fatura anterior com compras. */
  previousCents: number | null;
  /** Média da categoria nas até 3 faturas anteriores com compras; null sem elas. */
  averageCents: number | null;
  /** Compras e estornos da categoria, mais recentes primeiro. */
  purchases: Transaction[];
}

export interface InvoiceBreakdown {
  totalCents: number;
  previousTotalCents: number | null;
  averageTotalCents: number | null;
  /** Quantas faturas entraram na média (0–3). */
  averageOf: number;
  categories: CategoryLine[];
}

const categoryOf = (tx: Transaction) => (typeof tx.category === 'string' && tx.category.trim()) || 'Diversos';
const signed = (tx: Transaction) => (isIncome(tx.type) ? -1 : 1) * getTransactionAbsCentavos(tx);

function byCategory(inv: CardStatementInvoice): Map<string, number> {
  const out = new Map<string, number>();
  for (const tx of inv.purchases) out.set(categoryOf(tx), (out.get(categoryOf(tx)) ?? 0) + signed(tx));
  return out;
}

const invoiceTotal = (inv: CardStatementInvoice) => inv.chargesCents - inv.creditsCents;
const hasPurchases = (inv: CardStatementInvoice | undefined): inv is CardStatementInvoice =>
  !!inv && inv.purchases.some(tx => !isIncome(tx.type));

/**
 * Categorias da fatura escolhida, da maior para a menor, comparadas com a
 * fatura do mês anterior e com a média das até 3 faturas anteriores (meses de
 * calendário; uma fatura sem compras lançadas fica fora da conta).
 */
export function invoiceBreakdown(
  invoices: readonly CardStatementInvoice[],
  selected: CardStatementInvoice,
): InvoiceBreakdown {
  const byComp = new Map(invoices.map(inv => [inv.competencia, inv]));
  const previous = byComp.get(shiftMonth(selected.competencia, -1));
  const prev = hasPurchases(previous) ? previous : null;
  const history = [1, 2, 3].map(d => byComp.get(shiftMonth(selected.competencia, -d))).filter(hasPurchases);

  const current = byCategory(selected);
  const prevMap = prev ? byCategory(prev) : null;
  const historyMaps = history.map(byCategory);
  const totalCents = invoiceTotal(selected);
  const positiveTotal = [...current.values()].reduce((s, v) => s + Math.max(0, v), 0);

  const categories: CategoryLine[] = [...current.entries()].map(([category, cents]) => {
    const purchases = selected.purchases.filter(tx => categoryOf(tx) === category);
    return {
      category,
      cents,
      sharePct: positiveTotal > 0 ? Math.round((Math.max(0, cents) * 100) / positiveTotal) : 0,
      count: purchases.filter(tx => !isIncome(tx.type)).length,
      previousCents: prevMap ? (prevMap.get(category) ?? 0) : null,
      averageCents: historyMaps.length > 0
        ? Math.round(historyMaps.reduce((s, m) => s + (m.get(category) ?? 0), 0) / historyMaps.length)
        : null,
      purchases,
    };
  }).sort((a, b) => b.cents - a.cents || a.category.localeCompare(b.category, 'pt-BR'));

  return {
    totalCents,
    previousTotalCents: prev ? invoiceTotal(prev) : null,
    averageTotalCents: history.length > 0
      ? Math.round(history.reduce((s, inv) => s + invoiceTotal(inv), 0) / history.length)
      : null,
    averageOf: history.length,
    categories,
  };
}

/** Variação em % (inteiro) de `base` para `value`; null sem base positiva. */
export function changePct(value: number, base: number | null): number | null {
  if (base === null || base <= 0) return null;
  return Math.round(((value - base) * 100) / base);
}

// ─── Lote B: limite e datas ──────────────────────────────────────────────────

export type LimitLevel = 'baixo' | 'medio' | 'alto';

export interface CardLimitAndDates {
  usedCents: number;
  limitCents: number;
  /** Uso do limite, 0–100+ (inteiro; pode passar de 100). */
  usedPct: number;
  /** Até 33% baixo, até 89% médio, 90% ou mais alto (faixas do Copilot). */
  level: LimitLevel;
  availableCents: number;
  /** Próximo fechamento (hoje incluído) e quantos dias faltam. */
  closingDateISO: string;
  daysToClosing: number;
  /** Próximo vencimento a pagar e quantos dias faltam. */
  dueDateISO: string;
  daysToDue: number;
  /** Dia do fechamento: comprando nele, a compra só vence na fatura seguinte. */
  bestDay: number;
  /** Vencimento de quem compra no próximo melhor dia. */
  bestDayDueISO: string;
}

export interface LimitInput {
  limitCents: number;
  /** Fatura fechada a pagar + fatura atual + parcelas futuras. */
  openTotalCents: number;
  closingDay: number;
  dueDay: number;
  /** Vencimento da fatura fechada ainda a pagar, quando há. */
  closedDueDateISO?: string | null;
}

export function limitLevel(pct: number): LimitLevel {
  if (pct >= 90) return 'alto';
  if (pct > 33) return 'medio';
  return 'baixo';
}

export function cardLimitAndDates(input: LimitInput, todayISO: string): CardLimitAndDates {
  const today = todayISO.slice(0, 10);
  const { limitCents, openTotalCents, closingDay, dueDay } = input;
  const usedPct = limitCents > 0 ? Math.round((openTotalCents * 100) / limitCents) : 0;

  // Fatura atual: a janela que contém hoje fecha no mês seguinte ao início.
  const current = invoiceCompetenciaForDate(today, closingDay);
  const closingDateISO = clampedDate(shiftMonth(current, 1), closingDay);
  const currentDueISO = closedInvoiceDueDate(shiftMonth(current, 1), closingDay, dueDay);
  const closedDue = input.closedDueDateISO && input.closedDueDateISO >= today ? input.closedDueDateISO : null;
  const dueDateISO = closedDue ?? currentDueISO;
  // Compra no dia do fechamento já cai na fatura seguinte.
  const bestDayDueISO = closedInvoiceDueDate(shiftMonth(current, 2), closingDay, dueDay);

  return {
    usedCents: openTotalCents,
    limitCents,
    usedPct,
    level: limitLevel(usedPct),
    availableCents: Math.max(0, limitCents - openTotalCents),
    closingDateISO,
    daysToClosing: daysBetween(today, closingDateISO),
    dueDateISO,
    daysToDue: daysBetween(today, dueDateISO),
    // Fechamento 29–31 num mês curto cai no último dia: o melhor dia segue a data real.
    bestDay: Number(closingDateISO.slice(8, 10)),
    bestDayDueISO,
  };
}
