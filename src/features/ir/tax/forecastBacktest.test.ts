import { expect, it } from 'vitest';
import { computeAnnualAdjustment } from './taxEngine';

// IT-045 / HT11. Experimento sintético, sem projeção ativa na interface.
// npx vitest run src/features/ir/tax/forecastBacktest.test.ts
// Valores em centavos. Positivo = pagar. IRRF arbitrário de 900/mês.
// Referências congeladas fora do motor (Python Decimal, meio para cima).
// https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026
// Renda anual -> base simplificada -> imposto de tabela - redução - retenções.
const cases = [
  { july: 600_000, final: 757_534 - 40_143 - 1_080_000 }, // 84.000 -> 67.200
  { july: 800_000, final: 1_064_434 - 1_080_000 }, // 96.000 -> 78.360
  { july: 1_000_000, final: 1_394_434 - 1_080_000 }, // 108.000 -> 90.360
];

function balance(taxableIncomeCents: number) {
  const result = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents, withholdingCents: 1_080_000 });
  expect(result.status).toBe('complete');
  return result.projectedTaxDueCents - result.projectedRefundCents;
}

it('HT11 · reproduz nove cortes sem antecipar o reajuste de julho', () => {
  const average: number[] = [];
  const fixed: number[] = [];
  const actual: number[] = [];
  for (const scenario of cases) {
    // Somente salário fixo. Sem 13º, gratificações ou deduções legais.
    const year = Array.from({ length: 12 }, (_, i) => i < 6 ? 800_000 : scenario.july);
    expect(balance(year.reduce((sum, x) => sum + x, 0))).toBe(scenario.final);
    for (const month of [3, 6, 9]) {
      const known = year.slice(0, month);
      const paid = known.reduce((sum, x) => sum + x, 0);
      average.push(balance(Math.round(paid * 12 / month)));
      fixed.push(balance(paid + known[month - 1]! * (12 - month)));
      actual.push(scenario.final);
    }
  }

  function metrics(predictions: number[]) {
    const errors = predictions.map((x, i) => Math.abs(x - actual[i]!));
    return {
      count: errors.length,
      signs: predictions.filter((x, i) => Math.sign(x) === Math.sign(actual[i]!)).length,
      meanAbsolute: Math.round(errors.reduce((sum, x) => sum + x, 0) / errors.length),
      maxAbsolute: Math.max(...errors),
    };
  }

  expect(metrics(average)).toEqual({ count: 9, signs: 7, meanAbsolute: 176_702, maxAbsolute: 347_043 });
  expect(metrics(fixed)).toEqual({ count: 9, signs: 7, meanAbsolute: 150_454, maxAbsolute: 347_043 });
});
