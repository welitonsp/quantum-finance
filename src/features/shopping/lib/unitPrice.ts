// Preço por kg ou litro — motor puro, centavos inteiros.
// Usa o tamanho da embalagem escrito no nome do produto (readProductPackage,
// que recusa multipacks e nomes ambíguos) ou a própria unidade quando o item
// é vendido a peso ou volume.

import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation, ShoppingUnit } from '../../../shared/types/shopping';
import { canonicalProductKey } from './priceIntelligence';
import { classifyProduct, readProductPackage } from './productIdentity';

export interface BaseUnitPrice {
  /** Centavos por kg ou por litro, arredondado meio para cima. */
  cents: Centavos;
  per: 'kg' | 'L';
}

function perThousand(unitCents: number, base: number): number {
  // unitCents × 1000 / base, meio para cima, só com inteiros.
  const numerator = unitCents * 1000;
  return Math.trunc((numerator + Math.trunc(base / 2)) / base);
}

/** Quanto sai o kg ou o litro; null quando não dá para saber com segurança. */
export function pricePerBaseUnit(
  productName: string,
  unitPriceCents: number,
  unit: ShoppingUnit | string,
): BaseUnitPrice | null {
  if (!Number.isSafeInteger(unitPriceCents) || unitPriceCents <= 0) return null;
  if (unit === 'kg') return { cents: unitPriceCents as Centavos, per: 'kg' };
  if (unit === 'L') return { cents: unitPriceCents as Centavos, per: 'L' };
  if (unit === 'g' || unit === 'mL') return null; // preço por grama não vem das notas; evita escala errada
  // Só un e pct são uma embalagem só. Dúzia vale 12; caixa não diz quantas vêm, então não chuta.
  const packs = unit === 'un' || unit === 'pct' ? 1 : unit === 'dz' ? 12 : 0;
  if (packs === 0) return null;
  const pack = readProductPackage(productName);
  if (!pack || pack.baseQuantity <= 0) return null;
  const cents = perThousand(unitPriceCents, pack.baseQuantity * packs);
  if (!Number.isSafeInteger(cents) || cents <= 0) return null;
  return { cents: cents as Centavos, per: pack.unit === 'g' ? 'kg' : 'L' };
}

export interface PackageOption {
  productName: string;
  store: string;
  unitPriceCents: Centavos;
  perBase: BaseUnitPrice;
  observedAt: string;
}

export interface PackageComparison {
  family: string;
  per: 'kg' | 'L';
  /** Opções da mais barata por kg/litro para a mais cara. */
  options: PackageOption[];
  /** Diferença por kg/litro entre a mais cara e a mais barata. */
  spreadCents: Centavos;
}

/**
 * Agrupa por família de produto (arroz, leite, sabão…) e compara o preço por
 * kg ou litro do último preço de cada produto em cada loja. Só entram famílias
 * com pelo menos dois produtos diferentes e preço por kg/litro distinto.
 */
export function comparePackages(
  observations: readonly PriceObservation[],
  /** Data de hoje (aaaa-mm-dd): preços com data futura são de listas agendadas, não pagos. */
  today?: string,
): PackageComparison[] {
  const latest = new Map<string, PriceObservation>();
  for (const obs of observations) {
    if (today && obs.observedAt > today) continue;
    const key = `${canonicalProductKey(obs.productName)}|${obs.store.trim()}`;
    const prev = latest.get(key);
    if (!prev || obs.observedAt > prev.observedAt || (obs.observedAt === prev.observedAt && obs.createdAt > prev.createdAt)) {
      latest.set(key, obs);
    }
  }

  const groups = new Map<string, { family: string; per: 'kg' | 'L'; options: PackageOption[] }>();
  for (const obs of latest.values()) {
    const perBase = pricePerBaseUnit(obs.productName, obs.unitPriceCents, obs.unit);
    if (!perBase) continue;
    const identity = classifyProduct({ description: obs.productName });
    if (!identity.familyKey || !identity.family) continue;
    const key = `${identity.familyKey}|${perBase.per}`;
    const group = groups.get(key) ?? { family: identity.family, per: perBase.per, options: [] };
    group.options.push({
      productName: obs.productName,
      store: obs.store.trim(),
      unitPriceCents: obs.unitPriceCents,
      perBase,
      observedAt: obs.observedAt,
    });
    groups.set(key, group);
  }

  const result: PackageComparison[] = [];
  for (const group of groups.values()) {
    const products = new Set(group.options.map((o) => canonicalProductKey(o.productName)));
    if (products.size < 2) continue;
    group.options.sort((a, b) => a.perBase.cents - b.perBase.cents
      || (a.productName < b.productName ? -1 : a.productName > b.productName ? 1 : 0));
    const spread = group.options[group.options.length - 1]!.perBase.cents - group.options[0]!.perBase.cents;
    if (spread <= 0) continue;
    result.push({ family: group.family, per: group.per, options: group.options, spreadCents: spread as Centavos });
  }
  return result.sort((a, b) => b.spreadCents - a.spreadCents || (a.family < b.family ? -1 : 1));
}
