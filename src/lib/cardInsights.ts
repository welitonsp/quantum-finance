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

// ─── Lote D: evolução por categoria ──────────────────────────────────────────
// Ideias: evolução de 6 meses do cartão (Mobills), tendência por categoria e
// mês atual x média (Monarch), períodos de 6/12 meses (YNAB) e gastos futuros
// marcados à parte no gráfico (Spendee).

export type EvolutionKind = 'passada' | 'atual' | 'futura';

export interface EvolutionMonth {
  competencia: string;
  /** "jan/27": mês em que a fatura vence. */
  label: string;
  kind: EvolutionKind;
  /** Compras menos estornos da fatura. */
  totalCents: number;
  /** Valor por categoria (as do topo e "Outras"); 0 quando não houve. */
  byCategory: Record<string, number>;
}

export interface CategoryEvolution {
  /** Categorias do gráfico, da maior para a menor no período; "Outras" por último. */
  categories: string[];
  months: EvolutionMonth[];
  /** Fatura atual (aberta), quando está no período. */
  currentCents: number | null;
  /** Média das faturas passadas do período com lançamentos; null sem elas. */
  averageCents: number | null;
  averageOf: number;
}

const MESES_CURTOS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const monthLabel = (inv: CardStatementInvoice) => {
  const ref = inv.dueDateISO ?? inv.closingDateISO;
  return `${MESES_CURTOS[Number(ref.slice(5, 7)) - 1] ?? '?'}/${ref.slice(2, 4)}`;
};

/**
 * Faturas dos últimos `months` meses até a atual, por categoria, mais até
 * `futureMonths` faturas futuras com parcelas já lançadas. O período começa
 * na primeira fatura com lançamentos (compras ou estornos): meses antes de qualquer compra lançada não
 * viram barras zeradas.
 */
export function categoryEvolution(
  invoices: readonly CardStatementInvoice[],
  currentCompetencia: string,
  months = 6,
  maxCategories = 5,
  futureMonths = 3,
): CategoryEvolution {
  const oldest = shiftMonth(currentCompetencia, -(months - 1));
  const lastFuture = shiftMonth(currentCompetencia, futureMonths);
  const inWindow = invoices
    .filter(inv => inv.competencia >= oldest && inv.competencia <= lastFuture && inv.purchases.length > 0)
    .sort((a, b) => a.competencia.localeCompare(b.competencia));
  if (inWindow.length === 0) return { categories: [], months: [], currentCents: null, averageCents: null, averageOf: 0 };

  // Ranking das categorias pelo que já passou (passadas + atual); só futuras, pelo futuro.
  const realized = inWindow.filter(inv => inv.competencia <= currentCompetencia);
  const rankBase = realized.length > 0 ? realized : inWindow;
  const totals = new Map<string, number>();
  for (const inv of rankBase) for (const [cat, v] of byCategory(inv)) totals.set(cat, (totals.get(cat) ?? 0) + v);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR')).map(([c]) => c);
  const allCats = new Set<string>();
  for (const inv of inWindow) for (const cat of byCategory(inv).keys()) allCats.add(cat);
  for (const cat of allCats) if (!ranked.includes(cat)) ranked.push(cat);
  // Uma categoria do usuário chamada "Outras" entra no balde agregado, sem duplicar a barra.
  const hasOther = ranked.length > maxCategories;
  const top = hasOther ? ranked.filter(c => c !== 'Outras').slice(0, maxCategories - 1) : ranked;
  const categories = hasOther ? [...top, 'Outras'] : top;

  // Meses seguidos do primeiro com compras até o último (atual ou futura), sem buracos.
  const byComp = new Map(inWindow.map(inv => [inv.competencia, inv]));
  const first = inWindow[0]!.competencia;
  const last = inWindow[inWindow.length - 1]!.competencia;
  const end = last > currentCompetencia ? last : currentCompetencia;
  // Mês sem fatura: o rótulo usa a mesma distância entre início e vencimento das outras.
  const sample = inWindow[0]!;
  const ref = (sample.dueDateISO ?? sample.closingDateISO).slice(0, 7);
  const [ry, rm] = ref.split('-').map(Number) as [number, number];
  const [sy, sm] = sample.competencia.split('-').map(Number) as [number, number];
  const dueOffset = (ry - sy) * 12 + (rm - sm);
  const out: EvolutionMonth[] = [];
  const withEntries = new Set<string>();
  for (let comp = first; comp <= end; comp = shiftMonth(comp, 1)) {
    const inv = byComp.get(comp) ?? invoices.find(i => i.competencia === comp);
    const kind: EvolutionKind = comp < currentCompetencia ? 'passada' : comp === currentCompetencia ? 'atual' : 'futura';
    const row: Record<string, number> = Object.fromEntries(categories.map(c => [c, 0]));
    let total = 0;
    if (inv) {
      if (inv.purchases.length > 0) withEntries.add(comp);
      for (const [cat, v] of byCategory(inv)) {
        const key = top.includes(cat) ? cat : 'Outras';
        row[key] = (row[key] ?? 0) + v;
        total += v;
      }
    }
    let label: string;
    if (inv) label = monthLabel(inv);
    else {
      const due = shiftMonth(comp, dueOffset);
      label = `${MESES_CURTOS[Number(due.slice(5, 7)) - 1] ?? '?'}/${due.slice(2, 4)}`;
    }
    out.push({ competencia: comp, label, kind, totalCents: total, byCategory: row });
  }

  // Fatura com lançamentos entra na média mesmo que estornos zerem o total.
  const past = out.filter(m => m.kind === 'passada' && withEntries.has(m.competencia));
  const current = out.find(m => m.kind === 'atual');
  return {
    categories,
    months: out,
    currentCents: current ? current.totalCents : null,
    averageCents: past.length > 0 ? Math.round(past.reduce((s, m) => s + m.totalCents, 0) / past.length) : null,
    averageOf: past.length,
  };
}
