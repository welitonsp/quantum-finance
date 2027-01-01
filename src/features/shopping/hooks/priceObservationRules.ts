// Regras puras do histórico de preços, iguais no Firebase e no Supabase.
import type { PriceObservation } from '../../../shared/types/shopping';
import type { PriceObservationCreateInput } from '../../../shared/schemas/shoppingSchemas';

/** `id` nasce no aparelho: mandar o mesmo preço de novo não duplica. */
export type PriceBatchItem = { id: string; payload: PriceObservationCreateInput };

export const PRICE_BATCH_STATUSES = ['gravado', 'ja_gravado', 'limite', 'invalido'] as const;
/** `limite`: passou de 240 preços na última hora e pode ser enviado depois. */
export type PriceBatchStatus = typeof PRICE_BATCH_STATUSES[number];

export interface UsePriceObservationsReturn {
  observations: PriceObservation[];
  loading: boolean;
  /** O histórico carregado pertence à sessão atual e não falhou. */
  referenceReady?: boolean;
  /** Grava os preços de uma vez e diz o que houve com cada um, na mesma ordem. */
  recordObservations: (batch: readonly PriceBatchItem[]) => Promise<PriceBatchStatus[]>;
  forProduct: (productName: string) => PriceObservation[];
}

/** Teto de observações carregadas (as mais recentes). */
export const PRICE_OBSERVATIONS_LIMIT = 500;

/**
 * Preços que servem de base para comparar e prever: os que vieram de nota fiscal.
 * Preço com `sourceListId` é a estimativa digitada ao criar uma lista (o app sempre
 * gravou assim) e nunca prova uma compra; data futura também não.
 */
export function paidObservations(observations: readonly PriceObservation[], today: string): PriceObservation[] {
  return observations.filter((o) => !o.sourceListId && o.observedAt <= today);
}

export function normalizeProductName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Até 20 observações do mesmo produto, na ordem recebida (mais recentes primeiro). */
export function observationsForProduct(observations: PriceObservation[], productName: string): PriceObservation[] {
  const normalized = normalizeProductName(productName);
  return observations
    .filter((o) => normalizeProductName(o.productName) === normalized)
    .slice(0, 20);
}
