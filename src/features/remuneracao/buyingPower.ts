import Decimal from 'decimal.js';

export function buyingPower(start: number, end: number, ipca: string) {
  if (!Number.isSafeInteger(start) || start <= 0 || !Number.isSafeInteger(end) || end <= 0 ||
    !/^-?\d{1,3}(,\d{1,6})?$/.test(ipca.trim())) return null;
  const factor = new Decimal(ipca.trim().replace(',', '.')).div(100).plus(1);
  if (!factor.isPositive() || factor.isZero()) return null;
  const target = factor.times(start).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  if (!Number.isSafeInteger(target)) return null;
  const growth = new Decimal(end).div(start);
  return {
    target, difference: end - target,
    nominal: growth.minus(1).times(100).toFixed(2),
    real: growth.div(factor).minus(1).times(100).toFixed(2),
  };
}
