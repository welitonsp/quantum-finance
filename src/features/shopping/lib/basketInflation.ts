// Inflação da sua cesta — motor puro, centavos inteiros e basis points.
// Para cada produto comprado mais de uma vez na MESMA loja dentro da janela,
// compara o primeiro preço com o último. A cesta soma esses preços (uma
// unidade de cada), então produtos caros pesam mais, como numa compra real.

import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import { canonicalProductKey, deltaBps } from './priceIntelligence';

export interface BasketItemChange {
  productKey: string;
  displayName: string;
  store: string;
  fromCents: Centavos;
  toCents: Centavos;
  fromDate: string;
  toDate: string;
  bps: number;
}

export interface BasketInflation {
  /** Variação da cesta em basis points (1% = 100). */
  bps: number;
  firstTotalCents: Centavos;
  lastTotalCents: Centavos;
  products: number;
  from: string;
  to: string;
  /** Maiores altas, até 3. */
  topRises: BasketItemChange[];
  /** Todos os produtos que entraram na conta, cada um com o próprio período. */
  items: BasketItemChange[];
}

function shiftMonths(iso: string, months: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  const date = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function basketInflation(
  observations: readonly PriceObservation[],
  today: string,
  windowMonths = 12,
): BasketInflation | null {
  const since = shiftMonths(today, -windowMonths);
  const groups = new Map<string, PriceObservation[]>();
  for (const obs of observations) {
    if (!Number.isSafeInteger(obs.unitPriceCents) || obs.unitPriceCents <= 0) continue;
    if (obs.observedAt < since || obs.observedAt > today) continue;
    // A unidade entra na chave: R$/kg e R$/un do mesmo nome não são o mesmo preço.
    const key = `${canonicalProductKey(obs.productName)}|${obs.store.trim()}|${(obs.unit ?? '').trim().toLowerCase()}`;
    const list = groups.get(key);
    if (list) list.push(obs);
    else groups.set(key, [obs]);
  }

  const changes: BasketItemChange[] = [];
  for (const [key, list] of groups) {
    list.sort((a, b) => (a.observedAt < b.observedAt ? -1 : a.observedAt > b.observedAt ? 1
      : a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : 0));
    const first = list[0]!;
    const last = list[list.length - 1]!;
    if (first.observedAt === last.observedAt) continue;
    const bps = deltaBps(first.unitPriceCents, last.unitPriceCents);
    if (bps === null) continue;
    changes.push({
      productKey: key.split('|')[0]!,
      displayName: last.productName,
      store: last.store.trim(),
      fromCents: first.unitPriceCents,
      toCents: last.unitPriceCents,
      fromDate: first.observedAt,
      toDate: last.observedAt,
      bps,
    });
  }
  if (changes.length === 0) return null;

  let firstTotal = 0;
  let lastTotal = 0;
  let from = changes[0]!.fromDate;
  let to = changes[0]!.toDate;
  for (const c of changes) {
    firstTotal += c.fromCents;
    lastTotal += c.toCents;
    if (c.fromDate < from) from = c.fromDate;
    if (c.toDate > to) to = c.toDate;
  }
  const bps = deltaBps(firstTotal, lastTotal);
  if (bps === null) return null;

  const topRises = changes
    .filter((c) => c.bps > 0)
    .sort((a, b) => b.bps - a.bps || (a.productKey < b.productKey ? -1 : 1))
    .slice(0, 3);

  return {
    bps,
    firstTotalCents: firstTotal as Centavos,
    lastTotalCents: lastTotal as Centavos,
    products: changes.length,
    from,
    to,
    topRises,
    items: changes,
  };
}

/** bps inteiro → "+1,23%" sem float. */
export function formatBpsPct(bps: number): string {
  const sign = bps > 0 ? '+' : bps < 0 ? '−' : '';
  const abs = Math.abs(bps);
  return `${sign}${Math.trunc(abs / 100)},${String(abs % 100).padStart(2, '0')}%`;
}

