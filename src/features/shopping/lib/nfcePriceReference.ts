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
