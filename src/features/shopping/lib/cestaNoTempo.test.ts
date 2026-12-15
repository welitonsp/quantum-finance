import { describe, expect, it } from 'vitest';
import type { PriceObservation, ShoppingUnit } from '../../../shared/types/shopping';
import { basketInflation, formatBpsPct } from './basketInflation';
import { restockLineTotalCents, suggestRestock } from './restock';
import { comparePackages, pricePerBaseUnit } from './unitPrice';

let seq = 0;
function obs(productName: string, observedAt: string, cents: number, store = 'Loja A', unit: ShoppingUnit = 'un'): PriceObservation {
  seq += 1;
  return {
    id: `o${seq}`, uid: 'u1', productName, store,
    unitPriceCents: cents as PriceObservation['unitPriceCents'],
    quantity: '1', unit, observedAt,
    createdAt: `${observedAt}T00:00:${String(seq % 60).padStart(2, '0')}Z`, schemaVersion: 1,
  };
}

describe('pricePerBaseUnit', () => {
  it('calcula o kg e o litro pelo tamanho no nome', () => {
    expect(pricePerBaseUnit('arroz patosul 5kg tp1', 2349, 'un')).toEqual({ cents: 470, per: 'kg' });
    expect(pricePerBaseUnit('azeite andorinha 500ml', 2399, 'un')).toEqual({ cents: 4798, per: 'L' });
    expect(pricePerBaseUnit('batata cong 1.05kg crinkle', 1799, 'un')).toEqual({ cents: 1713, per: 'kg' });
  });

  it('usa o próprio preço quando o item é vendido a peso', () => {
    expect(pricePerBaseUnit('filezinho peito 1kg', 1749, 'kg')).toEqual({ cents: 1749, per: 'kg' });
  });

  it('não chuta quando não há tamanho ou é multipack', () => {
    expect(pricePerBaseUnit('arroz', 2000, 'un')).toBeNull();
    expect(pricePerBaseUnit('leite 12x1l', 6000, 'un')).toBeNull();
    expect(pricePerBaseUnit('saco lixo 40un', 949, 'un')).toBeNull();
  });

  it('conta a dúzia como 12 embalagens e não chuta caixa', () => {
    expect(pricePerBaseUnit('leite 1L', 6000, 'dz')).toEqual({ cents: 500, per: 'L' });
    expect(pricePerBaseUnit('biscoito 200g', 500, 'pct')).toEqual({ cents: 2500, per: 'kg' });
    expect(pricePerBaseUnit('leite 1L', 6000, 'cx')).toBeNull();
  });
});

describe('comparePackages', () => {
  it('compara embalagens da mesma família pelo preço por kg', () => {
    const groups = comparePackages([
      obs('arroz patosul 5kg tp1', '2026-12-14', 2349),
      obs('arroz camil 1kg tp1', '2026-12-14', 699),
      obs('feijao dia a dia 1kg carioca', '2026-12-14', 699),
    ]);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ family: 'Arroz', per: 'kg', spreadCents: 699 - 470 });
    expect(groups[0]!.options.map((o) => o.productName)).toEqual(['arroz patosul 5kg tp1', 'arroz camil 1kg tp1']);
  });

  it('ignora preço de lista agendada para o futuro', () => {
    const out = comparePackages([
      obs('arroz tio joao 1kg', '2026-12-01', 700),
      obs('arroz tio joao 5kg', '2026-12-01', 3000),
      obs('arroz tio joao 1kg', '2026-12-22', 100),
    ], '2026-12-15');
    expect(out[0]!.options[0]!.productName).toBe('arroz tio joao 5kg');
  });

  it('ignora família com um produto só', () => {
    expect(comparePackages([obs('arroz patosul 5kg', '2026-12-14', 2349)])).toEqual([]);
  });
});

describe('suggestRestock', () => {
  const history = [
    obs('leite italac 1l', '2026-11-01', 489),
    obs('leite italac 1l', '2026-11-08', 489),
    obs('leite italac 1l', '2026-11-15', 499),
    obs('cafe 500g', '2026-10-01', 1999),
    obs('cafe 500g', '2026-11-01', 1999),
    obs('arroz 5kg', '2026-12-14', 2349),
  ];

  it('sugere o que passou do intervalo típico e diz quando', () => {
    const out = suggestRestock(history, '2026-11-21');
    expect(out.map((s) => [s.displayName, s.everyDays, s.dueInDays])).toEqual([
      ['leite italac 1l', 7, 1],
    ]);
    expect(out[0]).toMatchObject({ lastUnitPriceCents: 499, purchases: 3, lastStore: 'Loja A' });
  });

  it('não sugere produto comprado uma vez só nem o que parou de ser comprado', () => {
    const out = suggestRestock(history, '2026-12-28');
    expect(out.find((s) => s.displayName.startsWith('arroz'))).toBeUndefined();
    expect(out.find((s) => s.displayName.startsWith('leite'))).toBeUndefined(); // 43 dias > 3 × 7
    expect(out.map((s) => s.displayName)).toEqual(['cafe 500g']);
  });

  it('junta compras a menos de 3 dias como uma só', () => {
    const out = suggestRestock([
      obs('pao', '2026-12-01', 900), obs('pao', '2026-12-02', 900), obs('pao', '2026-12-08', 900),
    ], '2026-12-15');
    expect(out[0]).toMatchObject({ everyDays: 7, dueInDays: 0, purchases: 2 });
  });

  it('conta o prazo da compra mais recente, mesmo colada na anterior', () => {
    const history2 = [obs('pao', '2026-12-01', 900), obs('pao', '2026-12-08', 900), obs('pao', '2026-12-10', 900)];
    expect(suggestRestock(history2, '2026-12-12')).toEqual([]);
    expect(suggestRestock(history2, '2026-12-15')[0]).toMatchObject({ everyDays: 7, dueInDays: 2, lastBoughtOn: '2026-12-10' });
  });

  it('ignora lista agendada para o futuro ao aprender o intervalo', () => {
    const out = suggestRestock([
      obs('pao', '2026-12-01', 900), obs('pao', '2026-12-08', 900), obs('pao', '2026-12-22', 950),
    ], '2026-12-15');
    expect(out[0]).toMatchObject({ everyDays: 7, dueInDays: 0, purchases: 2, lastUnitPriceCents: 900 });
  });

  it('calcula o total com a quantidade inteira, arredondando só no fim', () => {
    expect(restockLineTotalCents('0.375', 2000)).toBe(750);
    expect(restockLineTotalCents('0,333', 1000)).toBe(333);
    expect(restockLineTotalCents('2', 499)).toBe(998);
    expect(restockLineTotalCents('abc', 499)).toBe(499);
  });
});

describe('basketInflation', () => {
  it('soma primeiro e último preço de cada produto na mesma loja', () => {
    const result = basketInflation([
      obs('arroz', '2026-06-01', 2000), obs('arroz', '2026-12-01', 2200),
      obs('feijao', '2026-07-01', 800), obs('feijao', '2026-12-01', 800),
      obs('cafe', '2026-12-01', 1999), // uma vez só: fora
      obs('arroz', '2026-06-01', 1000, 'Loja B'), // outra loja, uma vez só: fora
    ], '2026-12-15');
    expect(result).toMatchObject({
      firstTotalCents: 2800, lastTotalCents: 3000, products: 2, from: '2026-06-01', to: '2026-12-01', bps: 714,
    });
    expect(result!.topRises.map((r) => r.productKey)).toEqual(['arroz']);
    expect(formatBpsPct(result!.bps)).toBe('+7,14%');
  });

  it('fica de fora o que é mais antigo que 12 meses e devolve null sem pares', () => {
    expect(basketInflation([obs('arroz', '2025-01-01', 1000), obs('arroz', '2025-06-01', 1200)], '2026-12-15')).toBeNull();
    expect(basketInflation([obs('arroz', '2026-12-14', 1000)], '2026-12-15')).toBeNull();
  });

  it('não compara preço por kg com preço por unidade do mesmo produto', () => {
    expect(basketInflation([
      obs('tomate', '2026-11-01', 1000, 'Loja A', 'kg'), obs('tomate', '2026-12-01', 500, 'Loja A', 'un'),
    ], '2026-12-15')).toBeNull();
  });

  it('mostra queda com sinal de menos', () => {
    expect(formatBpsPct(-250)).toBe('−2,50%');
  });
});
