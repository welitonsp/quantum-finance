import { describe, expect, it } from 'vitest';
import type { PriceObservation } from '../../../shared/types/shopping';
import { suggestRestock } from '../lib/restock';
import { paidObservations } from './priceObservationRules';

function obs(id: string, observedAt: string, sourceListId?: string): PriceObservation {
  return {
    id, uid: 'u1', productName: 'arroz', store: 'Loja A', unitPriceCents: 500 as PriceObservation['unitPriceCents'],
    quantity: '1', unit: 'un', observedAt, createdAt: `${observedAt}T10:00:00Z`, schemaVersion: 1,
    ...(sourceListId ? { sourceListId } : {}),
  };
}

describe('paidObservations', () => {
  it('fica só com preço de nota até hoje: estimativa de lista e data futura saem', () => {
    const all = [obs('nota', '2026-12-14'), obs('hoje', '2026-12-15'), obs('lista', '2026-12-10', 'l1'), obs('futuro', '2026-12-16')];
    expect(paidObservations(all, '2026-12-15').map((o) => o.id)).toEqual(['nota', 'hoje']);
  });

  it('duas listas não viram duas compras na reposição', () => {
    const estimates = [obs('a', '2026-12-01', 'l1'), obs('b', '2026-12-08', 'l2')];
    expect(suggestRestock(paidObservations(estimates, '2026-12-15'), '2026-12-15')).toEqual([]);
  });
});
