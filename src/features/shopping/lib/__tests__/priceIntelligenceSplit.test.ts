import { describe, expect, it } from 'vitest';
import type { PriceObservation } from '../../../../shared/types/shopping';
import { lineTotalCents } from '../lineTotal';
import { cheapestSplitBasket } from '../priceIntelligence';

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

describe('lineTotalCents', () => {
  it('conserva a quantidade decimal e arredonda só o total', () => {
    expect(lineTotalCents('3', 500)).toBe(1500);
    expect(lineTotalCents('1,5', 333)).toBe(500);
    expect(lineTotalCents('0.255', 1000)).toBe(255);
    expect(lineTotalCents('0,005', 2000)).toBe(10);
  });

  it('não inventa conta para quantidade ou preço inválidos', () => {
    for (const quantity of ['abc', '', '0', '-1', '1e3']) expect(lineTotalCents(quantity, 100)).toBeNull();
    expect(lineTotalCents('1', 10.5)).toBeNull();
    expect(lineTotalCents('9', Number.MAX_SAFE_INTEGER)).toBeNull();
  });
});

const basket = (items: Array<[string, string]>) => items.map(([productName, quantity]) => ({ productName, quantity, unit: 'un' }));

describe('cheapestSplitBasket — cada item na loja mais barata', () => {
  const observations = [
    obs('arroz', 'Loja A', 2000), obs('arroz', 'Loja B', 2200),
    obs('feijão', 'Loja A', 900), obs('feijão', 'Loja B', 800),
    obs('café', 'Loja B', 1500),
  ];

  it('escolhe a loja mais barata por item e soma com a quantidade', () => {
    const split = cheapestSplitBasket(
      basket([['Arroz', '2'], ['FEIJAO', '1']]),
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
      basket([['café', '1'], ['sabão', '1']]),
      observations,
    );
    expect(split.totalCents).toBe(1500);
    expect(split.missingProducts).toEqual(['sabao']);
    expect(split.totalItems).toBe(2);
  });

  it('no empate de preço prefere a loja que já leva mais itens', () => {
    const tie = [obs('leite', 'Loja Z', 500), obs('leite', 'Loja B', 500), ...observations];
    const split = cheapestSplitBasket(
      basket([['leite', '1'], ['café', '1']]),
      tie,
    );
    expect(split.items[0]!.store).toBe('Loja B');
    expect(split.stores).toEqual(['Loja B']);
  });

  it('usa o último preço de cada loja, não o mais antigo', () => {
    const history = [obs('ovo', 'Loja A', 1000, '2026-11-01'), obs('ovo', 'Loja A', 1400, '2026-12-01'), obs('ovo', 'Loja B', 1200)];
    const split = cheapestSplitBasket(basket([['ovo', '1']]), history);
    expect(split.items[0]).toMatchObject({ store: 'Loja B', unitPriceCents: 1200, unit: 'un' });
  });
});
