import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { rulesFor } from './rules2026';

// IT-020/043: validar antes da publicação. Nenhuma entrada externa é ativada.
const cents = z.number().int().nonnegative();
const rate = z.string().regex(/^0(?:\.\d{1,12})?$/);
const brackets = z.array(z.strictObject({
  upToCents: cents.nullable(), rate, deductionCents: cents,
})).min(2).refine(rows => rows.every((row, i) => {
  const lower = rows[i - 1];
  const ordered = !lower || (Number(row.rate) > Number(lower.rate) && row.deductionCents >= lower.deductionCents);
  return ordered && (i === rows.length - 1
    ? row.upToCents === null
    : row.upToCents !== null && row.upToCents > (lower?.upToCents ?? 0));
}), 'Faixas fora de ordem ou sem faixa final aberta');

const reduction = z.strictObject({
  fullUpToCents: cents, maxCents: cents, partialUpToCents: cents, constantCents: cents, coefficient: rate,
}).refine(r => r.fullUpToCents < r.partialUpToCents && Number(r.coefficient) > 0);

const schema = z.strictObject({
  calendarYear: z.number().int(), fiscalYear: z.number().int(),
  version: z.string(), status: z.literal('ACTIVE'),
  monthly: z.strictObject({
    brackets, reduction, simplifiedDiscountCents: cents, dependentCents: cents, retirement65ExemptionCents: cents,
  }).nullable(),
  annual: z.strictObject({
    brackets, reduction: reduction.nullable(), simplifiedRate: rate, simplifiedCapCents: cents,
    dependentCents: cents, educationCapPerPersonCents: cents, privatePensionCapRate: rate,
    retirement65MonthlyExemptionCents: cents,
    minimumTax: z.strictObject({ aboveCents: cents, fullFromCents: cents, maxRate: rate })
      .refine(r => r.aboveCents < r.fullFromCents).nullable(),
  }),
  references: z.array(z.strictObject({
    ruleId: z.string(), norm: z.string().trim().min(1), provision: z.string().trim().min(1),
    verifiedOn: z.iso.date(), url: z.url({ protocol: /^https$/, hostname: /^(?:www\.)?(?:planalto\.)?gov\.br$/ }),
  })).min(1),
}).refine(r => {
  const ids = new Set(r.references.map(ref => ref.ruleId));
  const prefix = 'irpf.' + r.calendarYear + '.';
  const required = ['anual.tabela', 'anual.simplificado', 'anual.dependente', 'anual.instrucao',
    'anual.deducoes', 'anual.previdencia_complementar', 'anual.isencao65', 'anual.isencao65.13'];
  if (r.monthly) required.push('mensal.tabela', 'mensal.reducao', 'mensal.simplificado', 'mensal.dependente', 'mensal.isencao65');
  if (r.annual.minimumTax) required.push('anual.minimo');
  if (r.annual.reduction) required.push('anual.reducao');
  return r.fiscalYear === r.calendarYear + 1 && r.version.startsWith('irpf-' + r.calendarYear + '.')
    && /^irpf-\d{4}\.\d+$/.test(r.version) && ids.size === r.references.length
    && r.references.every(ref => ref.ruleId.startsWith(prefix))
    && required.every(id => ids.has(prefix + id));
}, 'Exercício, versão ou referências incompatíveis');

describe('Pacotes fiscais publicados', () => {
  it.each([2025, 2026])('valida o pacote de %i e a competência suportada', year => {
    const parsed = schema.parse(rulesFor(year));
    expect(parsed.calendarYear).toBe(year);
    expect(Boolean(parsed.monthly)).toBe(year === 2026);
    expect(Boolean(parsed.annual.minimumTax)).toBe(year === 2026);
    expect(Boolean(parsed.annual.reduction)).toBe(year === 2026);
  });

  it('rejeita divergências antes de integrar', () => {
    const current = rulesFor(2026)!;
    const annual = current.annual;
    for (const patch of [
      { fiscalYear: 2026 }, { version: 'irpf-2025.1' }, { status: 'UNDER_REVIEW' },
      { references: current.references.slice(1) }, { references: [...current.references, current.references[0]] },
      { annual: { ...annual, simplifiedCapCents: 1.5 } },
      { annual: { ...annual, simplifiedRate: '20%' } },
      { annual: { ...annual, brackets: [...annual.brackets].reverse() } },
    ]) expect(schema.safeParse({ ...current, ...patch }).success).toBe(false);
  });
});
