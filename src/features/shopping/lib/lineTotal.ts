import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';

/**
 * Quantidade × preço por unidade, arredondado ao centavo (meio para cima), com a
 * quantidade decimal inteira: 0,005 kg não vira 1. Null quando a conta não é possível.
 */
export function lineTotalCents(quantity: string, unitPriceCents: number): Centavos | null {
  const text = quantity.trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(text) || !Number.isSafeInteger(unitPriceCents) || unitPriceCents < 0) return null;
  const q = new Decimal(text);
  if (q.lte(0)) return null;
  const total = q.times(unitPriceCents).toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  return total.lte(Number.MAX_SAFE_INTEGER) ? (total.toNumber() as Centavos) : null;
}
