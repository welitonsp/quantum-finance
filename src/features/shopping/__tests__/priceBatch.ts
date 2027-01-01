import type { PriceBatchItem, PriceBatchStatus } from '../hooks/priceObservationRules';
import type { PriceObservationCreateInput } from '../../../shared/schemas/shoppingSchemas';

/** Responde ao lote item por item com a simulação de cada preço; recusa vira `invalido`. */
export function batchOf(onRecord: (payload: PriceObservationCreateInput) => Promise<unknown>) {
  return async (batch: readonly PriceBatchItem[]): Promise<PriceBatchStatus[]> => {
    const statuses: PriceBatchStatus[] = [];
    for (const { payload } of batch) {
      statuses.push(await onRecord(payload).then(() => 'gravado' as const, () => 'invalido' as const));
    }
    return statuses;
  };
}
