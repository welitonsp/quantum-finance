// Correção pela inflação (IPCA) — motor puro, sem I/O, em centavos e Decimal.js.
// Metas de longo prazo digitadas em reais de hoje perdem poder de compra até o
// prazo; aqui calculamos quanto o mesmo valor vai custar na data, com um IPCA de
// referência fixo (não é previsão: é uma régua para não planejar em valor nominal).
import Decimal from 'decimal.js';
import type { Centavos } from '../shared/types/money';

/** IPCA de referência: 4,5% ao ano (teto da meta do CMN até 2024; média recente). */
export const REFERENCE_IPCA_ANNUAL = '0.045';

/** "4,5%" para exibir junto do número. */
export function formatReferenceIpca(annual: string = REFERENCE_IPCA_ANNUAL): string {
  return `${new Decimal(annual).times(100).toDecimalPlaces(2).toString().replace('.', ',')}%`;
}

/**
 * Valor de hoje corrigido para daqui a `months` meses (pode ser fracionário):
 * cents × (1 + ipca)^(months/12), arredondado ao centavo. Meses ≤ 0 → sem correção.
 */
export function inflateCents(
  todayCents: Centavos | number,
  months: number | Decimal,
  annual: string = REFERENCE_IPCA_ANNUAL,
): Centavos {
  const m = new Decimal(months);
  if (!m.isFinite() || m.lte(0)) return todayCents as Centavos;
  const factor = new Decimal(1).plus(annual).pow(m.div(12));
  return new Decimal(todayCents).times(factor).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() as Centavos;
}

/** Inverso: quanto um valor futuro vale em reais de hoje. */
export function deflateCents(
  futureCents: Centavos | number,
  months: number | Decimal,
  annual: string = REFERENCE_IPCA_ANNUAL,
): Centavos {
  const m = new Decimal(months);
  if (!m.isFinite() || m.lte(0)) return futureCents as Centavos;
  const factor = new Decimal(1).plus(annual).pow(m.div(12));
  return new Decimal(futureCents).div(factor).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() as Centavos;
}
