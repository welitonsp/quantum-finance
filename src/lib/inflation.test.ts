import { describe, it, expect } from 'vitest';
import { inflateCents, deflateCents, formatReferenceIpca, REFERENCE_IPCA_ANNUAL } from './inflation';

describe('inflation (IPCA de referência)', () => {
  it('referência é 4,5% ao ano', () => {
    expect(REFERENCE_IPCA_ANNUAL).toBe('0.045');
    expect(formatReferenceIpca()).toBe('4,5%');
  });

  it('12 meses corrige exatamente pela taxa anual', () => {
    expect(inflateCents(100000, 12)).toBe(104500);
  });

  it('R$ 100 mil de hoje em 10 anos custam cerca de R$ 155 mil', () => {
    // 1,045^10 = 1,55296942...
    expect(inflateCents(10_000_000, 120)).toBe(15_529_694);
  });

  it('prazo fracionário usa juros compostos mensais', () => {
    // 1,045^(6/12) = 1,02225242...
    expect(inflateCents(100000, 6)).toBe(102225);
  });

  it('sem prazo ou prazo vencido não corrige', () => {
    expect(inflateCents(100000, 0)).toBe(100000);
    expect(inflateCents(100000, -3)).toBe(100000);
  });

  it('deflacionar desfaz a correção', () => {
    expect(deflateCents(104500, 12)).toBe(100000);
    expect(deflateCents(15_529_694, 120)).toBe(10_000_000);
  });

  it('resultado é sempre centavo inteiro', () => {
    expect(Number.isSafeInteger(inflateCents(33333, 7.3))).toBe(true);
  });
});
