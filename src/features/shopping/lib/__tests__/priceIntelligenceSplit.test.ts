import { describe, expect, it } from 'vitest';
import type { PriceObservation } from '../../../../shared/types/shopping';
import { basketFromItems, cheapestSplitBasket, quantityTimes100 } from '../priceIntelligence';

let seq = 0;
function obs(productName: string, store: string, unitPriceCents: number, observedAt = '2026-12-01'): PriceObservation {
  seq += 1;
  return {
    id: `o${seq}`, uid: 'u1', productName, store,
    unitPriceCents: unitPriceCents as PriceObservation['unitPriceCents'],
    quantity: '1', unit: 'un', observedAt,
    createdAt: `2026-12-01T00:00:${String(seq).padStart(2, '0')}Z`, schemaVersion: 1,
  };
}

describe('quantityTimes100', () => {
  it('lê decimais com vírgula ou ponto e cai em 1× quando inválido', () => {
    expect(quantityTimes100('2')).toBe(200);
    expect(quantityTimes100('1,5')).toBe(150);
    expect(quantityTimes100('0.255')).toBe(25);
    expect(quantityTimes100('abc')).toBe(100);
    expect(quantityTimes100('0')).toBe(100);
  });
});

describe('cheapestSplitBasket — cada item na loja mais barata', () => {
  const observations = [
    obs('arroz', 'Loja A', 2000), obs('arroz', 'Loja B', 2200),
    obs('feijão', 'Loja A', 900), obs('feijão', 'Loja B', 800),
    obs('café', 'Loja B', 1500),
  ];

  it('escolhe a loja mais barata por item e soma com a quantidade', () => {
    const split = cheapestSplitBasket(
      basketFromItems([{ productName: 'Arroz', quantity: '2' }, { productName: 'FEIJAO', quantity: '1' }]),
      observations,
    );
    expect(split.items.map((i) => [i.productKey, i.store, i.totalCents])).toEqual([
      ['arroz', 'Loja A', 4000],
      ['feijao', 'Loja B', 800],
    ]);
    expect(split.totalCents).toBe(4800);
    expect(split.stores).toEqual(['Loja A', 'Loja B']);
    expect(split.missingProducts).toEqual([]);
  });

  it('separa os itens sem preço conhecido', () => {
    const split = cheapestSplitBasket(
      basketFromItems([{ productName: 'café', quantity: '1' }, { productName: 'sabão', quantity: '1' }]),
      observations,
    );
    expect(split.totalCents).toBe(1500);
    expect(split.missingProducts).toEqual(['sabao']);
    expect(split.totalItems).toBe(2);
  });

  it('no empate de preço prefere a loja que já leva mais itens', () => {
    const tie = [obs('leite', 'Loja Z', 500), obs('leite', 'Loja B', 500), ...observations];
    const split = cheapestSplitBasket(
      basketFromItems([{ productName: 'leite', quantity: '1' }, { productName: 'café', quantity: '1' }]),
      tie,
    );
    expect(split.items[0]!.store).toBe('Loja B');
    expect(split.stores).toEqual(['Loja B']);
  });

  it('usa o último preço de cada loja, não o mais antigo', () => {
    const history = [obs('ovo', 'Loja A', 1000, '2026-11-01'), obs('ovo', 'Loja A', 1400, '2026-12-01'), obs('ovo', 'Loja B', 1200)];
    const split = cheapestSplitBasket(basketFromItems([{ productName: 'ovo', quantity: '1' }]), history);
    expect(split.items[0]).toMatchObject({ store: 'Loja B', unitPriceCents: 1200, unit: 'un' });
  });
});
