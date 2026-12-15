import type { PriceObservation } from '../../../shared/types/shopping';

/** Lojas distintas e data mais recente dos preços registrados (dd/mm/aaaa). */
export function resumirPrecos(observations: readonly PriceObservation[]): { lojas: number; ultimo: string } | null {
  const lojas = new Set<string>();
  let ultimo = '';
  for (const obs of observations) {
    const loja = obs.store.trim().toLowerCase();
    if (loja) lojas.add(loja);
    if (/^\d{4}-\d{2}-\d{2}$/.test(obs.observedAt) && obs.observedAt > ultimo) ultimo = obs.observedAt;
  }
  if (!ultimo) return null;
  return { lojas: lojas.size, ultimo: ultimo.split('-').reverse().join('/') };
}
