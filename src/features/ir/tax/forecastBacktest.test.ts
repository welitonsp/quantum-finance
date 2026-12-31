import { expect, it } from 'vitest';
import { projectPayroll } from './payrollForecast';
import { computeAnnualAdjustment } from './taxEngine';

// IT-045 / HT11. Referência sintética da projeção por salário fixo.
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

function metrics(predictions: number[], actual: number[]) {
  const errors = predictions.map((x, i) => Math.abs(x - actual[i]!));
  return {
    count: errors.length,
    signs: predictions.filter((x, i) => Math.sign(x) === Math.sign(actual[i]!)).length,
    meanAbsolute: Math.round(errors.reduce((sum, x) => sum + x, 0) / errors.length),
    maxAbsolute: Math.max(...errors),
  };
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
      const rows = known.map((taxableIncomeCents, i) => ({
        month: i + 1, taxableIncomeCents, withholdingCents: 90_000, officialPensionCents: 0,
      }));
      const projection = projectPayroll(month, rows, rows[month - 1]!);
      expect(projection?.annual.withholdingCents).toBe(1_080_000);
      fixed.push(balance(projection!.annual.taxableIncomeCents));
      actual.push(scenario.final);
    }
  }

  expect(metrics(average, actual)).toEqual({ count: 9, signs: 7, meanAbsolute: 176_702, maxAbsolute: 347_043 });
  expect(metrics(fixed, actual)).toEqual({ count: 9, signs: 7, meanAbsolute: 150_454, maxAbsolute: 347_043 });
});

it('HT11 · não repete extras e separa IRRF e previdência realizados dos previstos', () => {
  const fixed = { taxableIncomeCents: 800_000, withholdingCents: 90_000, officialPensionCents: 70_000 };
  const paid = { month: 1, taxableIncomeCents: 950_000, withholdingCents: 130_000, officialPensionCents: 80_000 };
  expect(projectPayroll(1, [paid], fixed)).toEqual({
    actual: { taxableIncomeCents: 950_000, withholdingCents: 130_000, officialPensionCents: 80_000 },
    future: { taxableIncomeCents: 8_800_000, withholdingCents: 990_000, officialPensionCents: 770_000 },
    annual: { taxableIncomeCents: 9_750_000, withholdingCents: 1_120_000, officialPensionCents: 850_000 },
  });
  const year = Array.from({ length: 12 }, (_, i) => ({ ...fixed, month: i + 1 }));
  expect(projectPayroll(12, year, fixed)?.future.taxableIncomeCents).toBe(0);
  expect(projectPayroll(2, [paid], fixed)).toBeNull();
  expect(projectPayroll(2, [paid, paid], fixed)).toBeNull();
  expect(projectPayroll(2, [paid, { ...paid, month: 3 }], fixed)).toBeNull();
  expect(projectPayroll(0, [], fixed)).toBeNull();
  expect(projectPayroll(1, [{ ...paid, withholdingCents: -1 }], fixed)).toBeNull();
  expect(projectPayroll(1, [paid], { ...fixed, officialPensionCents: 0.5 })).toBeNull();
  expect(projectPayroll(1, [paid], { ...fixed, taxableIncomeCents: Number.MAX_SAFE_INTEGER })).toBeNull();
});

// Em setembro, um extra de 2.000 com retenção adicional de 500.
// Referências anuais independentes em centavos, base após desconto de 17.640.
// Compara hipóteses informadas, sem supor que os reajustes já eram conhecidos.
it.each([
  [700_000, 60_000, 1_036_934, 1_040_000], // base 77.360
  [800_000, 90_000, 1_119_434, 1_130_000], // base 80.360
  [1_000_000, 130_000, 1_284_434, 1_250_000], // base 86.360
])('HT11 · renda mensal %i com retenção %i após setembro', (salary, tax, assessed, withheld) => {
  const rows = Array.from({ length: 9 }, (_, i) => ({
    month: i + 1, taxableIncomeCents: i === 8 ? 1_000_000 : 800_000,
    withholdingCents: i === 8 ? 140_000 : 90_000, officialPensionCents: 70_000,
  }));
  const projection = projectPayroll(9, rows, {
    taxableIncomeCents: salary, withholdingCents: tax, officialPensionCents: 80_000,
  })!;
  expect(projection.annual.officialPensionCents).toBe(870_000);
  expect(projection.annual.withholdingCents).toBe(withheld);
  const result = computeAnnualAdjustment({ calendarYear: 2026, ...projection.annual });
  expect(result.status).toBe('complete');
  expect(result.best?.assessedTaxCents).toBe(assessed);
  expect(result.projectedTaxDueCents - result.projectedRefundCents).toBe(assessed - withheld);
});

it('HT11 · soma o extra futuro uma vez em qualquer corte, sem contaminar o realizado', () => {
  const fixed = { taxableIncomeCents: 800_000, withholdingCents: 90_000, officialPensionCents: 70_000 };
  const extra = { taxableIncomeCents: 200_000, withholdingCents: 20_000, officialPensionCents: 10_000 };
  for (const cut of [1, 6, 9, 11]) {
    const rows = Array.from({ length: cut }, (_, i) => ({ ...fixed, month: i + 1 }));
    const projection = projectPayroll(cut, rows, fixed, extra)!;
    expect(projection.actual.taxableIncomeCents).toBe(cut * fixed.taxableIncomeCents);
    expect(projection.annual).toEqual({ taxableIncomeCents: 9_800_000, withholdingCents: 1_100_000, officialPensionCents: 850_000 });
    // Referência AC 2026 em reais (98.000 - 17.640) × 27,5% - 10.904,66 - 11.000.
    expect(computeAnnualAdjustment({ calendarYear: 2026, ...projection.annual }).projectedTaxDueCents).toBe(19_434);
    for (const invalid of [-1, 0.5, Number.MAX_SAFE_INTEGER]) {
      expect(projectPayroll(cut, rows, fixed, { ...extra, withholdingCents: invalid })).toBeNull();
    }
  }
  const year = Array.from({ length: 12 }, (_, i) => ({ ...fixed, month: i + 1 }));
  expect(projectPayroll(12, year, fixed, extra)).toBeNull();
});

// IT-045. Seis trajetórias fictícias, dois cortes correlacionados por trajetória.
// Somente a parte já paga entra na projeção. Em junho a hipótese comum é
// R$ 2.000 / R$ 200 de IRRF no semestre. Em setembro simula-se mais um
// pagamento igual ao observado em julho. É uma hipótese de teste, não uma
// sugestão automática de repetir extras no produto.
it('HT11 · mede o erro quando extras e retenções divergem da hipótese inicial', () => {
  const fixed = { taxableIncomeCents: 800_000, withholdingCents: 90_000, officialPensionCents: 0 };
  // Julho e dezembro (extra, IRRF) e saldo de fechamento independente em centavos.
  // Python Decimal, tabela acima: (96.000 + extras - 17.640) × 27,5% - 10.904,66 - 10.800 - IRRF extra.
  const paths = [
    [0, 0, 0, 0, -15_566],
    [100_000, 10_000, 120_000, 15_000, 19_934],
    [300_000, 70_000, 200_000, 10_000, 41_934],
    [200_000, 10_000, 0, 0, 29_434],
    [0, 0, 400_000, 40_000, 54_434],
    [100_000, 35_000, 50_000, 15_000, -24_316],
  ] as const;
  const actual: number[] = [];
  const without: number[] = [];
  const withExtras: number[] = [];
  for (const [july, julyTax, december, decemberTax, final] of paths) {
    const year = Array.from({ length: 12 }, (_, i) => ({
      month: i + 1, officialPensionCents: 0,
      taxableIncomeCents: fixed.taxableIncomeCents + (i === 6 ? july : i === 11 ? december : 0),
      withholdingCents: fixed.withholdingCents + (i === 6 ? julyTax : i === 11 ? decemberTax : 0),
    }));
    for (const cut of [6, 9, 12]) {
      const known = year.slice(0, cut);
      const predict = (income: number, tax: number) => {
        const projected = projectPayroll(cut, known, fixed, {
          taxableIncomeCents: income, withholdingCents: tax, officialPensionCents: 0,
        })!;
        const result = computeAnnualAdjustment({ calendarYear: 2026, ...projected.annual });
        expect(result.status).toBe('complete');
        return result.projectedTaxDueCents - result.projectedRefundCents;
      };
      if (cut === 12) {
        expect(predict(0, 0)).toBe(final);
        continue;
      }
      actual.push(final);
      without.push(predict(0, 0));
      const paid = known[6];
      withExtras.push(paid ? predict(paid.taxableIncomeCents - fixed.taxableIncomeCents,
        paid.withholdingCents - fixed.withholdingCents) : predict(200_000, 20_000));
    }
  }
  expect(metrics(without, actual)).toEqual({ count: 12, signs: 6, meanAbsolute: 29_250, maxAbsolute: 70_000 });
  expect(metrics(withExtras, actual)).toEqual({ count: 12, signs: 9, meanAbsolute: 25_083, maxAbsolute: 70_000 });
  // O agregado esconde piora em setembro. Não promover a hipótese só pelo resultado global.
  const september = (values: number[]) => values.filter((_, index) => index % 2 === 1);
  expect(metrics(september(without), september(actual)).meanAbsolute).toBe(22_375);
  expect(metrics(september(withExtras), september(actual)).meanAbsolute).toBe(25_708);
});

// IT-045. Seis trajetórias sintéticas pareadas, sem extras nem deduções legais.
// Salário e IRRF mensais em reais a partir de julho, outubro e dezembro.
// Última coluna em centavos, calculada fora do motor com Python Decimal:
// (soma dos salários - 17.640) × 27,5% - 10.904,66 - soma do IRRF (AC 2026).
it('HT11 · mede por mês o efeito de atualizar a retenção junto com o salário', () => {
  const paths = [
    [9000, 1100, 9000, 1100, 9000, 1100, 29_434],
    [7500, 700, 7500, 700, 7500, 700, 21_934],
    [9500, 1250, 8000, 900, 8000, 1050, -11_816],
    [8500, 1100, 10000, 1300, 10500, 1450, 9_434],
    [8000, 900, 9800, 1200, 9500, 1170, 37_684],
    [10000, 1400, 7500, 850, 8200, 950, -17_566],
  ] as const;
  const period = (months: number, salary: number, tax: number) =>
    Array.from({ length: months }, () => ({
      taxableIncomeCents: salary * 100, withholdingCents: tax * 100, officialPensionCents: 0,
    }));
  const years = paths.map(([jul, taxJul, oct, taxOct, dec, taxDec]) =>
    [...period(6, 8000, 900), ...period(3, jul, taxJul), ...period(2, oct, taxOct), ...period(1, dec, taxDec)]
      .map((row, i) => ({ ...row, month: i + 1 })));
  const actual = paths.map(row => row[6]);
  const predict = (cut: number, updateTax: boolean) => years.map(year => {
    const known = year.slice(0, cut);
    const last = known[cut - 1]!;
    const projection = projectPayroll(cut, known, {
      taxableIncomeCents: last.taxableIncomeCents,
      withholdingCents: updateTax ? last.withholdingCents : known[0]!.withholdingCents,
      officialPensionCents: 0,
    })!;
    const result = computeAnnualAdjustment({ calendarYear: 2026, ...projection.annual });
    expect(result.status).toBe('complete');
    return result.projectedTaxDueCents - result.projectedRefundCents;
  });
  expect(predict(12, true)).toEqual(actual);
  // Em junho todas as fichas são iguais. Nenhuma mudança futura pode afetar o saldo.
  expect(predict(6, true)).toEqual(Array(6).fill(-15_566));
  for (const [cut, signs, originalMean, originalMax, updatedMean, updatedMax] of [
    [6, 2, 27_750, 53_250, 27_750, 53_250],
    [9, 2, 82_750, 182_000, 30_250, 62_500],
    [11, 5, 24_292, 41_250, 5_125, 15_000],
  ] as const) {
    expect(metrics(predict(cut, false), actual)).toEqual({
      count: 6, signs, meanAbsolute: originalMean, maxAbsolute: originalMax,
    });
    expect(metrics(predict(cut, true), actual)).toEqual({
      count: 6, signs, meanAbsolute: updatedMean, maxAbsolute: updatedMax,
    });
  }
});

it('HT11 · aplica a mudança de salário só a partir do mês informado', () => {
  const fixed = { taxableIncomeCents: 800_000, withholdingCents: 90_000, officialPensionCents: 70_000 };
  const raise = { fromMonth: 10, taxableIncomeCents: 900_000, withholdingCents: 110_000, officialPensionCents: 80_000 };
  const rows = Array.from({ length: 6 }, (_, i) => ({ ...fixed, month: i + 1 }));
  // Julho a setembro no valor atual, outubro a dezembro no novo.
  expect(projectPayroll(6, rows, fixed, undefined, raise)?.future).toEqual({
    taxableIncomeCents: 3 * 800_000 + 3 * 900_000,
    withholdingCents: 3 * 90_000 + 3 * 110_000,
    officialPensionCents: 3 * 70_000 + 3 * 80_000,
  });
  // A partir do mês seguinte ao corte, o valor atual não se repete.
  expect(projectPayroll(6, rows, fixed, undefined, { ...raise, fromMonth: 7 })?.future.taxableIncomeCents).toBe(5_400_000);
  // Com extra e mudança, o extra entra uma vez.
  const extra = { taxableIncomeCents: 200_000, withholdingCents: 20_000, officialPensionCents: 10_000 };
  expect(projectPayroll(6, rows, fixed, extra, raise)?.future.taxableIncomeCents).toBe(5_300_000);
  for (const fromMonth of [6, 5, 13, 0, 9.5]) {
    expect(projectPayroll(6, rows, fixed, undefined, { ...raise, fromMonth })).toBeNull();
  }
  for (const invalid of [-1, 0.5, Number.MAX_SAFE_INTEGER]) {
    expect(projectPayroll(6, rows, fixed, undefined, { ...raise, withholdingCents: invalid })).toBeNull();
  }
  const year = Array.from({ length: 12 }, (_, i) => ({ ...fixed, month: i + 1 }));
  expect(projectPayroll(12, year, fixed, undefined, { ...raise, fromMonth: 12 })).toBeNull();
});
