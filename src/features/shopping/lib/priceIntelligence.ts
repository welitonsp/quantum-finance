// Motor puro de inteligência de preços — FASE Cesta Pessoal.
// Padrão dos motores do projeto (cardProjection/debtStrategy): ZERO I/O,
// ZERO float em valor monetário. Dinheiro em centavos inteiros; variações
// percentuais em BASIS POINTS inteiros (1% = 100 bps) calculados com
// aritmética inteira — nunca parseFloat/Math.round sobre reais.

import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import { lineTotalCents } from './lineTotal';

/** Chave canônica de produto: lowercase, espaços colapsados, sem acentos. */
export function canonicalProductKey(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}

/** Produto + unidade: preço por kg e preço por unidade do mesmo nome não se comparam. */
export function productUnitKey(productName: string, unit: string): string {
  return JSON.stringify([canonicalProductKey(productName), unit]);
}

export interface StorePriceSnapshot {
  store: string;
  /** Última observação (mais recente por observedAt, desempate por createdAt). */
  lastUnitPriceCents: Centavos;
  lastObservedAt: string;
  observationCount: number;
  minUnitPriceCents: Centavos;
  maxUnitPriceCents: Centavos;
}

export interface ProductPriceProfile {
  productKey: string;
  /** Unidade de todos os preços deste perfil. */
  unit: string;
  /** Nome de exibição: o da observação mais recente. */
  displayName: string;
  stores: StorePriceSnapshot[];
  /** Loja com o menor último preço. */
  bestStore: StorePriceSnapshot;
  /** Loja da observação mais recente (onde a tendência é medida). */
  latestStore: string;
  /** Variação do último preço vs o anterior NA MESMA LOJA da última compra;
   *  null quando só há 1 observação nessa loja. Em basis points (1% = 100). */
  trendBps: number | null;
  /** Delta absoluto correspondente ao trend, em centavos (com sinal). */
  trendDeltaCents: number | null;
}

/** Ordena observações da mais antiga para a mais recente (determinístico). */
function chronological(a: PriceObservation, b: PriceObservation): number {
  if (a.observedAt !== b.observedAt) return a.observedAt < b.observedAt ? -1 : 1;
  if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Variação em basis points via aritmética inteira (round-half-up simétrico). */
export function deltaBps(fromCents: number, toCents: number): number | null {
  if (!Number.isSafeInteger(fromCents) || !Number.isSafeInteger(toCents) || fromCents <= 0) {
    return null;
  }
  const numerator = (toCents - fromCents) * 10_000;
  const sign = numerator < 0 ? -1 : 1;
  const abs = Math.abs(numerator);
  return sign * Math.trunc((abs + Math.trunc(fromCents / 2)) / fromCents);
}

/**
 * Constrói o catálogo de perfis de preço por produto canônico e unidade a partir das
 * observações. Observações com centavos inválidos são ignoradas (fail-closed).
 */
export function buildPriceCatalog(observations: readonly PriceObservation[]): ProductPriceProfile[] {
  const byProduct = new Map<string, PriceObservation[]>();
  for (const obs of observations) {
    if (!Number.isSafeInteger(obs.unitPriceCents) || obs.unitPriceCents <= 0) continue;
    if (canonicalProductKey(obs.productName) === '') continue;
    const key = productUnitKey(obs.productName, obs.unit);
    const list = byProduct.get(key);
    if (list) list.push(obs);
    else byProduct.set(key, [obs]);
  }

  const profiles: ProductPriceProfile[] = [];
  for (const obsList of byProduct.values()) {
    obsList.sort(chronological);
    const latest = obsList[obsList.length - 1]!;

    const byStore = new Map<string, PriceObservation[]>();
    for (const obs of obsList) {
      const store = obs.store.trim();
      const list = byStore.get(store);
      if (list) list.push(obs);
      else byStore.set(store, [obs]);
    }

    const stores: StorePriceSnapshot[] = [];
    for (const [store, storeObs] of byStore) {
      const last = storeObs[storeObs.length - 1]!;
      let min = storeObs[0]!.unitPriceCents;
      let max = storeObs[0]!.unitPriceCents;
      for (const o of storeObs) {
        if (o.unitPriceCents < min) min = o.unitPriceCents;
        if (o.unitPriceCents > max) max = o.unitPriceCents;
      }
      stores.push({
        store,
        lastUnitPriceCents: last.unitPriceCents,
        lastObservedAt: last.observedAt,
        observationCount: storeObs.length,
        minUnitPriceCents: min,
        maxUnitPriceCents: max,
      });
    }
    stores.sort((a, b) => a.lastUnitPriceCents - b.lastUnitPriceCents);

    // Tendência: última vs penúltima observação NA loja da observação mais recente.
    const latestStoreObs = byStore.get(latest.store.trim())!;
    let trendBps: number | null = null;
    let trendDeltaCents: number | null = null;
    if (latestStoreObs.length >= 2) {
      const prev = latestStoreObs[latestStoreObs.length - 2]!;
      trendDeltaCents = latest.unitPriceCents - prev.unitPriceCents;
      trendBps = deltaBps(prev.unitPriceCents, latest.unitPriceCents);
    }

    profiles.push({
      productKey: canonicalProductKey(latest.productName),
      unit: latest.unit,
      displayName: latest.productName,
      stores,
      bestStore: stores[0]!,
      latestStore: latest.store.trim(),
      trendBps,
      trendDeltaCents,
    });
  }

  profiles.sort((a, b) => (a.productKey < b.productKey ? -1 : a.productKey > b.productKey ? 1
    : a.unit < b.unit ? -1 : a.unit > b.unit ? 1 : 0));
  return profiles;
}

// ── Comparação de cesta por loja ─────────────────────────────────────────────

export interface BasketItemInput {
  productName: string;
  /** Quantidade decimal como a pessoa digitou: "3", "0,255". */
  quantity: string;
  unit: string;
}

interface BasketLine { key: string; productKey: string; quantity: string }

function basketLines(basket: readonly BasketItemInput[]): BasketLine[] {
  return basket
    .map((item) => ({
      key: productUnitKey(item.productName, item.unit),
      productKey: canonicalProductKey(item.productName),
      quantity: item.quantity,
    }))
    .filter((line) => line.productKey !== '');
}

function profilesByKey(catalog: readonly ProductPriceProfile[]): Map<string, ProductPriceProfile> {
  return new Map(catalog.map((p) => [productUnitKey(p.productKey, p.unit), p]));
}

export interface StoreBasketQuote {
  store: string;
  /** Itens da cesta com preço conhecido nesta loja. */
  coveredItems: number;
  totalItems: number;
  /** Custo total dos itens cobertos (preço × quantidade), em centavos. */
  totalCents: Centavos;
  /** Produtos sem preço na mesma unidade nesta loja (chaves canônicas). */
  missingProducts: string[];
}

export interface BasketComparison {
  quotes: StoreBasketQuote[];
  /** Melhor cotação entre lojas com cobertura TOTAL; null se nenhuma cobre tudo. */
  bestFullCoverage: StoreBasketQuote | null;
  /** Economia em centavos entre a melhor e a pior cotação de cobertura total. */
  savingsCents: Centavos;
}

/**
 * Compara o custo da cesta em cada loja conhecida, usando o ÚLTIMO preço
 * observado por loja NA MESMA UNIDADE do item pedido. Cada linha é arredondada
 * ao centavo por lineTotalCents. Preço em outra unidade ou quantidade ilegível
 * contam como "sem preço": a conta não é adivinhada.
 */
export function compareBasketAcrossStores(
  basket: readonly BasketItemInput[],
  observations: readonly PriceObservation[],
): BasketComparison {
  const catalog = buildPriceCatalog(observations);
  const profileByKey = profilesByKey(catalog);
  const validBasket = basketLines(basket);

  const allStores = new Set<string>();
  for (const profile of catalog) {
    for (const s of profile.stores) allStores.add(s.store);
  }

  const quotes: StoreBasketQuote[] = [];
  for (const store of allStores) {
    let totalCents = 0;
    let covered = 0;
    const missing: string[] = [];
    for (const item of validBasket) {
      const snapshot = profileByKey.get(item.key)?.stores.find((s) => s.store === store);
      const lineCents = snapshot ? lineTotalCents(item.quantity, snapshot.lastUnitPriceCents) : null;
      if (lineCents === null) {
        missing.push(item.productKey);
        continue;
      }
      covered += 1;
      totalCents += lineCents;
    }
    quotes.push({
      store,
      coveredItems: covered,
      totalItems: validBasket.length,
      totalCents: totalCents as Centavos,
      missingProducts: missing,
    });
  }

  // Ordena: maior cobertura primeiro; empate → mais barata primeiro.
  quotes.sort((a, b) =>
    b.coveredItems - a.coveredItems || a.totalCents - b.totalCents || (a.store < b.store ? -1 : 1));

  const fullCoverage = quotes.filter(
    (q) => q.totalItems > 0 && q.coveredItems === q.totalItems,
  );
  const bestFullCoverage = fullCoverage[0] ?? null;
  const worstFull = fullCoverage[fullCoverage.length - 1];
  const savingsCents = (bestFullCoverage && worstFull
    ? worstFull.totalCents - bestFullCoverage.totalCents
    : 0) as Centavos;

  return { quotes, bestFullCoverage, savingsCents };
}

// ── Cada item na loja mais barata ────────────────────────────────────────────

export interface SplitBasketItem {
  productKey: string;
  store: string;
  unitPriceCents: Centavos;
  totalCents: Centavos;
  lastObservedAt: string;
  /** Unidade em que esse preço foi registrado. */
  unit: string;
}

export interface SplitBasketQuote {
  /** Itens com preço conhecido em alguma loja, cada um na sua loja mais barata. */
  items: SplitBasketItem[];
  /** Soma dos itens cobertos (preço × quantidade). */
  totalCents: Centavos;
  /** Lojas usadas, da que leva mais itens para a que leva menos. */
  stores: string[];
  /** Produtos sem nenhum preço na mesma unidade (chaves canônicas). */
  missingProducts: string[];
  totalItems: number;
}

/**
 * Monta a cesta comprando cada item na loja com o menor ÚLTIMO preço conhecido.
 * Mesmas regras de quantidade e arredondamento de compareBasketAcrossStores.
 * Empate de preço: a loja que já leva mais itens da cesta, depois ordem alfabética,
 * para concentrar a compra no menor número de lojas.
 */
export function cheapestSplitBasket(
  basket: readonly BasketItemInput[],
  observations: readonly PriceObservation[],
): SplitBasketQuote {
  const catalog = buildPriceCatalog(observations);
  const profileByKey = profilesByKey(catalog);
  const validBasket = basketLines(basket);

  // Quantos itens da cesta cada loja tem preço — usado só para desempate.
  const coverage = new Map<string, number>();
  for (const item of validBasket) {
    for (const s of profileByKey.get(item.key)?.stores ?? []) {
      coverage.set(s.store, (coverage.get(s.store) ?? 0) + 1);
    }
  }

  const items: SplitBasketItem[] = [];
  const missing: string[] = [];
  let totalCents = 0;
  for (const item of validBasket) {
    const stores = profileByKey.get(item.key)?.stores ?? [];
    const best = [...stores].sort((a, b) =>
      a.lastUnitPriceCents - b.lastUnitPriceCents
      || (coverage.get(b.store) ?? 0) - (coverage.get(a.store) ?? 0)
      || (a.store < b.store ? -1 : a.store > b.store ? 1 : 0))[0];
    const lineCents = best ? lineTotalCents(item.quantity, best.lastUnitPriceCents) : null;
    if (!best || lineCents === null) {
      missing.push(item.productKey);
      continue;
    }
    totalCents += lineCents;
    items.push({
      productKey: item.productKey,
      store: best.store,
      unitPriceCents: best.lastUnitPriceCents,
      totalCents: lineCents,
      lastObservedAt: best.lastObservedAt,
      unit: profileByKey.get(item.key)!.unit,
    });
  }

  const perStore = new Map<string, number>();
  for (const it of items) perStore.set(it.store, (perStore.get(it.store) ?? 0) + 1);
  const stores = [...perStore.entries()]
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
    .map(([store]) => store);

  return {
    items,
    totalCents: totalCents as Centavos,
    stores,
    missingProducts: missing,
    totalItems: validBasket.length,
  };
}
