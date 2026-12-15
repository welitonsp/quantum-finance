// Lista que se repõe — motor puro.
// Olha em que dias cada produto foi comprado (preços registrados das notas e
// listas) e, quando há pelo menos duas compras em dias diferentes, estima o
// intervalo típico (mediana em dias) e quando a próxima deve acontecer.

import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation, ShoppingUnit } from '../../../shared/types/shopping';
import { canonicalProductKey } from './priceIntelligence';

export interface RestockSuggestion {
  productKey: string;
  displayName: string;
  lastBoughtOn: string;
  /** Intervalo típico entre compras, em dias. */
  everyDays: number;
  /** Dias até a próxima compra esperada (negativo = já passou). */
  dueInDays: number;
  purchases: number;
  lastUnitPriceCents: Centavos;
  lastStore: string;
  quantity: string;
  unit: ShoppingUnit;
}

const DAY_MS = 86_400_000;

function dayNumber(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!m) return null;
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isFinite(t) ? Math.round(t / DAY_MS) : null;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

export interface RestockOptions {
  /** Mostra o que vence em até N dias (padrão 3). */
  withinDays?: number;
  /** Intervalos menores que isso contam como a mesma compra (padrão 3 dias). */
  minGapDays?: number;
  /** Ignora produtos sem compra há mais que N intervalos (padrão 3): provavelmente deixou de comprar. */
  staleAfterIntervals?: number;
}

export function suggestRestock(
  observations: readonly PriceObservation[],
  today: string,
  options: RestockOptions = {},
): RestockSuggestion[] {
  const withinDays = options.withinDays ?? 3;
  const minGap = options.minGapDays ?? 3;
  const staleAfter = options.staleAfterIntervals ?? 3;
  const todayN = dayNumber(today);
  if (todayN === null) return [];

  const byProduct = new Map<string, PriceObservation[]>();
  for (const obs of observations) {
    const key = canonicalProductKey(obs.productName);
    const d = dayNumber(obs.observedAt);
    // Datas futuras são listas agendadas, não compras feitas: ficam fora do histórico.
    if (!key || d === null || d > todayN) continue;
    const list = byProduct.get(key);
    if (list) list.push(obs);
    else byProduct.set(key, [obs]);
  }

  const out: RestockSuggestion[] = [];
  for (const [productKey, list] of byProduct) {
    list.sort((a, b) => (a.observedAt < b.observedAt ? -1 : a.observedAt > b.observedAt ? 1
      : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    // Dias de compra distintos, juntando compras muito próximas.
    const days: number[] = [];
    for (const obs of list) {
      const d = dayNumber(obs.observedAt)!;
      if (days.length === 0 || d - days[days.length - 1]! >= minGap) days.push(d);
    }
    if (days.length < 2) continue;
    const gaps = days.slice(1).map((d, i) => d - days[i]!);
    const everyDays = median(gaps);
    if (everyDays <= 0) continue;
    // O prazo conta da compra mais recente, mesmo quando ela ficou junto da anterior no intervalo.
    const lastDay = dayNumber(list[list.length - 1]!.observedAt)!;
    const sinceLast = todayN - lastDay;
    if (sinceLast < 0 || sinceLast > everyDays * staleAfter) continue;
    const dueInDays = lastDay + everyDays - todayN;
    if (dueInDays > withinDays) continue;
    const last = list[list.length - 1]!;
    out.push({
      productKey,
      displayName: last.productName,
      lastBoughtOn: last.observedAt,
      everyDays,
      dueInDays,
      purchases: days.length,
      lastUnitPriceCents: last.unitPriceCents,
      lastStore: last.store.trim(),
      quantity: last.quantity || '1',
      unit: last.unit,
    });
  }
  return out.sort((a, b) => a.dueInDays - b.dueInDays || (a.productKey < b.productKey ? -1 : 1));
}

/** Total estimado de um item da lista de reposição, com a mesma conta do formulário de lista. */
export function restockLineTotalCents(quantity: string, unitPriceCents: number): number {
  try {
    const q = new Decimal(quantity.trim().replace(',', '.'));
    if (q.gt(0) && Number.isSafeInteger(unitPriceCents) && unitPriceCents > 0) {
      return q.times(unitPriceCents).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    }
  } catch { /* cai no preço unitário */ }
  return unitPriceCents;
}
