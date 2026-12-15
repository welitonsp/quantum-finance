import type { PriceObservation } from '../../../shared/types/shopping';
import { nfceCivilDate } from './nfceDate';
import { canonicalProductKey } from './priceIntelligence';

export function nfcePriceKey(productName: string, unit: string): string {
  return JSON.stringify([canonicalProductKey(productName), unit]);
}

export function indexPriorNfcePrices(
  observations: readonly PriceObservation[] | undefined,
  store: string,
  issueDay: string | null,
): ReadonlyMap<string, PriceObservation> {
  const index = new Map<string, PriceObservation>();
  const name = canonicalProductKey(store);
  if (!observations || !issueDay || !name) return index;

  for (const obs of observations) {
    if (canonicalProductKey(obs.store) !== name ||
      nfceCivilDate(obs.observedAt) !== obs.observedAt || obs.observedAt >= issueDay ||
      !Number.isSafeInteger(obs.unitPriceCents) || obs.unitPriceCents <= 0
    ) continue;
    const key = nfcePriceKey(obs.productName, obs.unit);
    const previous = index.get(key);
    if (!previous || obs.observedAt > previous.observedAt ||
      (obs.observedAt === previous.observedAt && obs.createdAt > previous.createdAt) ||
      (obs.observedAt === previous.observedAt && obs.createdAt === previous.createdAt && obs.id > previous.id)
    ) index.set(key, obs);
  }
  return index;
}

export interface NfceRecordedCandidate {
  productName: string;
  unit: string;
  unitPriceCents: number;
}

/**
 * Marca os itens da nota que já têm o MESMO preço gravado na mesma loja e no
 * mesmo dia de emissão (uma observação conta para um item só). Serve para não
 * repetir preços quando a mesma nota é importada de novo. Sem data de emissão
 * conhecida ou sem histórico confirmado, nada é marcado.
 */
export function matchAlreadyRecorded(
  observations: readonly PriceObservation[] | undefined,
  store: string,
  issueDay: string | null,
  items: readonly NfceRecordedCandidate[],
): boolean[] {
  const storeKey = canonicalProductKey(store);
  if (!observations || !issueDay || !storeKey) return items.map(() => false);
  const available = new Map<string, number>();
  const key = (name: string, unit: string, cents: number) => JSON.stringify([nfcePriceKey(name, unit), cents]);
  for (const obs of observations) {
    if (obs.observedAt !== issueDay || canonicalProductKey(obs.store) !== storeKey) continue;
    const k = key(obs.productName, obs.unit, obs.unitPriceCents);
    available.set(k, (available.get(k) ?? 0) + 1);
  }
  return items.map(item => {
    if (!Number.isSafeInteger(item.unitPriceCents) || item.unitPriceCents <= 0) return false;
    const k = key(item.productName, item.unit, item.unitPriceCents);
    const left = available.get(k) ?? 0;
    if (left <= 0) return false;
    available.set(k, left - 1);
    return true;
  });
}
