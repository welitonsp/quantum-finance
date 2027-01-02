import { describe, expect, it } from 'vitest';
import { marketCashImpact } from './marketBudget';

describe('Compras, simulador e chat usam a margem de Hoje', () => {
  it('separa a margem de caixa do orçamento e mostra a redução', () => {
    const text = marketCashImpact(55000, 18000, 25000);
    expect(text).toMatch(/restariam R\$\s*300,00 na margem/);
    expect(text).toMatch(/excesso seria de R\$\s*70,00/);
    expect(text).toMatch(/reduza para R\$\s*180,00/);
  });
  it('respeita o caixa quando ele limita a compra', () => {
    const text = marketCashImpact(1050, 3000, 1500);
    expect(text).toMatch(/faltariam R\$\s*4,50/);
    expect(text).toMatch(/reduza para R\$\s*10,50/);
    expect(marketCashImpact(-100, 3000, 1500)).not.toContain('reduza');
  });
  it('omite estimativa com leitura incompleta, preço inválido ou estouro', () => {
    expect(marketCashImpact(null, 200, 100)).toBeUndefined();
    expect(marketCashImpact(400, 200, 0)).toBeUndefined();
    expect(marketCashImpact(400, 200, 0.5)).toBeUndefined();
    expect(marketCashImpact(Number.MIN_SAFE_INTEGER, 200, 100)).toBeUndefined();
  });
});
