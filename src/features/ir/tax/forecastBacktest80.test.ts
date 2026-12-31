import { expect, it } from 'vitest';
import { projectPayroll, type PayrollAmounts, type PayrollChange } from './payrollForecast';
import { computeAnnualAdjustment, computeMonthlyWithholding } from './taxEngine';

// IT-045 / HT11. 80 trajetórias fictícias de 2026: 8 salários × 10 padrões de
// aumento, redução e extra, com previdência de 11% e IRRF mensal da tabela.
// Mede a previsão em quatro cortes contra o saldo de dezembro.
// npx vitest run src/features/ir/tax/forecastBacktest80.test.ts
// O saldo real sai do próprio motor, já conferido contra referências externas
// em forecastBacktest.test.ts e taxEngine.test.ts. Aqui o que se mede é o método.
const Y = 2026;
const BASES = [4000, 5500, 7000, 8500, 10000, 12000, 15000, 20000].map(reais => reais * 100);
const pct = (cents: number, p: number) => Math.round(cents * p / 100);

type Pattern = {
  name: string;
  regular: (month: number, base: number) => number;
  extra: (month: number, base: number) => number;
};
const PATTERNS: Pattern[] = [
  { name: 'fixo', regular: (_m, b) => b, extra: () => 0 },
  { name: 'aumento de 10% em julho', regular: (m, b) => m >= 7 ? pct(b, 110) : b, extra: () => 0 },
  { name: 'aumento de 10% em outubro', regular: (m, b) => m >= 10 ? pct(b, 110) : b, extra: () => 0 },
  { name: 'redução de 15% em julho', regular: (m, b) => m >= 7 ? pct(b, 85) : b, extra: () => 0 },
  { name: 'redução de 15% em novembro', regular: (m, b) => m >= 11 ? pct(b, 85) : b, extra: () => 0 },
  { name: 'extra de 50% em março', regular: (_m, b) => b, extra: (m, b) => m === 3 ? pct(b, 50) : 0 },
  { name: 'extra de 100% em agosto', regular: (_m, b) => b, extra: (m, b) => m === 8 ? b : 0 },
  { name: 'extra de 100% em dezembro', regular: (_m, b) => b, extra: (m, b) => m === 12 ? b : 0 },
  { name: 'aumento de 20% em agosto e extra em maio', regular: (m, b) => m >= 8 ? pct(b, 120) : b, extra: (m, b) => m === 5 ? pct(b, 60) : 0 },
  { name: 'redução de 10% em abril e extra em outubro', regular: (m, b) => m >= 4 ? pct(b, 90) : b, extra: (m, b) => m === 10 ? pct(b, 80) : 0 },
];

const pension = (cents: number) => pct(cents, 11);
const withholding = (cents: number) =>
  computeMonthlyWithholding({ calendarYear: Y, taxableIncomeCents: cents, officialPensionCents: pension(cents) }).taxCents;
const monthly = (cents: number): PayrollAmounts =>
  ({ taxableIncomeCents: cents, withholdingCents: withholding(cents), officialPensionCents: pension(cents) });
const add = (rows: readonly PayrollAmounts[]): PayrollAmounts => rows.reduce((sum, row) => ({
  taxableIncomeCents: sum.taxableIncomeCents + row.taxableIncomeCents,
  withholdingCents: sum.withholdingCents + row.withholdingCents,
  officialPensionCents: sum.officialPensionCents + row.officialPensionCents,
}), { taxableIncomeCents: 0, withholdingCents: 0, officialPensionCents: 0 });
const balance = (annual: PayrollAmounts) => {
  const result = computeAnnualAdjustment({ calendarYear: Y, ...annual });
  expect(result.status).toBe('complete');
  return result.projectedTaxDueCents - result.projectedRefundCents;
};

function metrics(errors: { predicted: number; actual: number }[]) {
  const absolute = errors.map(e => Math.abs(e.predicted - e.actual));
  return {
    count: errors.length,
    signs: errors.filter(e => Math.sign(e.predicted) === Math.sign(e.actual)).length,
    withinOneReal: absolute.filter(x => x <= 100).length,
    meanAbsolute: Math.round(absolute.reduce((sum, x) => sum + x, 0) / absolute.length),
    maxAbsolute: Math.max(...absolute),
  };
}

const CUTS = [3, 6, 9, 11] as const;
type Method = 'onlyPaid' | 'average' | 'lastRegular' | 'informed';
const results = Object.fromEntries((['onlyPaid', 'average', 'lastRegular', 'informed'] as Method[])
  .map(m => [m, Object.fromEntries(CUTS.map(c => [c, [] as { predicted: number; actual: number }[]]))])) as
  Record<Method, Record<number, { predicted: number; actual: number }[]>>;

for (const base of BASES) for (const pattern of PATTERNS) {
  const year = Array.from({ length: 12 }, (_, i) => ({
    month: i + 1, ...monthly(pattern.regular(i + 1, base) + pattern.extra(i + 1, base)),
  }));
  const actual = balance(add(year));
  for (const cut of CUTS) {
    const known = year.slice(0, cut);
    const paid = add(known);
    results.onlyPaid[cut]!.push({ predicted: balance(paid), actual });
    results.average[cut]!.push({ predicted: balance({
      taxableIncomeCents: Math.round(paid.taxableIncomeCents * 12 / cut),
      withholdingCents: Math.round(paid.withholdingCents * 12 / cut),
      officialPensionCents: Math.round(paid.officialPensionCents * 12 / cut),
    }), actual });
    // O que a simulação preenche: salário regular, IR e previdência do último mês.
    const recurring = monthly(pattern.regular(cut, base));
    results.lastRegular[cut]!.push({ predicted: balance(projectPayroll(cut, known, recurring)!.annual), actual });
    // A pessoa informa a mudança de salário e o extra que ainda virão.
    const future = Array.from({ length: 12 - cut }, (_, i) => cut + 1 + i);
    const changeAt = future.find(m => pattern.regular(m, base) !== pattern.regular(cut, base));
    const change: PayrollChange | undefined = changeAt
      ? { fromMonth: changeAt, ...monthly(pattern.regular(changeAt, base)) } : undefined;
    const extras = future.filter(m => pattern.extra(m, base) > 0);
    // O IR e a previdência do extra são a diferença que ele causa no mês em que entra.
    const variable = extras.length ? add(extras.map(m => {
      const regular = monthly(pattern.regular(m, base));
      const withExtra = monthly(pattern.regular(m, base) + pattern.extra(m, base));
      return {
        taxableIncomeCents: withExtra.taxableIncomeCents - regular.taxableIncomeCents,
        withholdingCents: withExtra.withholdingCents - regular.withholdingCents,
        officialPensionCents: withExtra.officialPensionCents - regular.officialPensionCents,
      };
    })) : undefined;
    results.informed[cut]!.push({ predicted: balance(projectPayroll(cut, known, recurring, variable, change)!.annual), actual });
  }
}

const byCut = (method: Method) => Object.fromEntries(CUTS.map(c => [c, metrics(results[method][c]!)]));
const row = (signs: number, withinOneReal: number, meanAbsolute: number, maxAbsolute: number) =>
  ({ count: 80, signs, withinOneReal, meanAbsolute, maxAbsolute });

it('HT11 · 80 trajetórias: só os meses pagos, como o app fazia, erram por milhares de reais', () => {
  expect(byCut('onlyPaid')).toEqual({
    3: row(55, 6, 414_060, 1_195_891), 6: row(56, 7, 498_061, 865_071),
    9: row(57, 8, 291_613, 441_011), 11: row(58, 9, 104_557, 178_669),
  });
});

it('HT11 · 80 trajetórias: a média dos meses pagos repete o extra', () => {
  expect(byCut('average')).toEqual({
    3: row(74, 30, 18_487, 114_006), 6: row(76, 30, 14_587, 104_927),
    9: row(77, 30, 9_264, 104_927), 11: row(79, 31, 4_384, 104_927),
  });
});

it('HT11 · 80 trajetórias: salário, IR e previdência do último mês, como a simulação preenche', () => {
  // O erro que sobra vem só do que muda depois do corte.
  expect(byCut('lastRegular')).toEqual({
    3: row(75, 36, 15_106, 104_927), 6: row(76, 37, 13_605, 104_927),
    9: row(78, 58, 6_341, 104_927), 11: row(79, 74, 2_905, 104_927),
  });
});

it('HT11 · 80 trajetórias: com a mudança de salário e o extra futuros informados, acerta no centavo', () => {
  expect(byCut('informed')).toEqual({ 3: row(80, 80, 0, 0), 6: row(80, 80, 0, 0), 9: row(80, 80, 0, 0), 11: row(80, 80, 0, 0) });
});
