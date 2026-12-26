import { describe, expect, it } from 'vitest';
import { computeAnnualAdjustment, type AnnualInput } from './taxEngine';
import { planTaxes } from './taxPlanning';

// Cenários sintéticos, sem dados reais.
const base: AnnualInput = {
  calendarYear: 2026,
  taxableIncomeCents: 12_000_000,
  withholdingCents: 1_500_000,
  officialPensionCents: 1_000_000,
  contributesToOfficialPension: true,
  healthCents: 600_000,
  dependents: 1,
};

function taxOf(input: AnnualInput): number {
  return computeAnnualAdjustment(input).best?.assessedTaxCents ?? 0;
}

describe('planTaxes', () => {
  it('compara as modalidades e aponta a de menor imposto', () => {
    const recs = planTaxes({ base });
    const r = computeAnnualAdjustment(base);
    const m = recs.find(x => x.id === 'modalidade');
    expect(m).toBeDefined();
    const diff = (r.simplified?.assessedTaxCents ?? 0) - (r.complete?.assessedTaxCents ?? 0);
    expect(m?.savingsCents).toBe(Math.abs(diff));
    expect(m?.title).toContain(diff > 0 ? 'completa' : 'simplificada');
  });

  it('dependente sem renda: incluir reduz o imposto pelo valor da dedução', () => {
    const [dep] = planTaxes({ base, dependentCandidates: [{ label: 'Pessoa A', taxableIncomeCents: 0, withholdingCents: 0 }] })
      .filter(x => x.id === 'dependente-0');
    const joint = taxOf({ ...base, dependents: 2 });
    expect(dep?.title).toBe('Declarar Pessoa A como dependente');
    expect(dep?.savingsCents).toBe(taxOf(base) - joint);
    expect(dep?.savingsCents).toBeGreaterThan(0);
  });

  it('dependente com renda própria alta: declarar separado sai mais barato', () => {
    const recs = planTaxes({
      base,
      dependentCandidates: [{ label: 'Pessoa B', taxableIncomeCents: 6_000_000, withholdingCents: 0, officialPensionCents: 0 }],
    });
    const dep = recs.find(x => x.id === 'dependente-0');
    const joint = taxOf({ ...base, taxableIncomeCents: 18_000_000, dependents: 2 });
    const separate = taxOf(base) + taxOf({ calendarYear: 2026, taxableIncomeCents: 6_000_000, withholdingCents: 0 });
    expect(separate).toBeLessThan(joint);
    expect(dep?.title).toBe('Pessoa B: declarar separado');
    expect(dep?.savingsCents).toBe(joint - separate);
  });

  it('PGBL: calcula o espaço até 12%, a economia e o prazo de 31/12', () => {
    const pgbl = planTaxes({ base }).find(x => x.id === 'pgbl');
    expect(pgbl?.outlayCents).toBe(1_440_000);
    expect(pgbl?.deadline).toBe('2026-12-31');
    const expected = taxOf(base) - taxOf({ ...base, privatePensionCents: 1_440_000 });
    expect(pgbl?.savingsCents).toBe(expected);
    expect(pgbl?.status).toBe(expected > 0 ? 'ELIGIBLE' : 'NO_BENEFIT');
    expect(pgbl?.cautions.join(' ')).toContain('resgate');
  });

  it('PGBL sem previdência oficial pede o dado em vez de recomendar', () => {
    const pgbl = planTaxes({ base: { ...base, officialPensionCents: 0, contributesToOfficialPension: false } }).find(x => x.id === 'pgbl');
    expect(pgbl?.status).toBe('NEEDS_DATA');
    expect(pgbl?.savingsCents).toBe(0);
  });

  it('ano sem regra homologada não gera recomendação', () => {
    expect(planTaxes({ base: { ...base, calendarYear: 2027 } })).toEqual([]);
  });

  it('ordena: elegíveis primeiro, maior benefício antes', () => {
    const recs = planTaxes({ base, dependentCandidates: [{ label: 'Pessoa A', taxableIncomeCents: 0, withholdingCents: 0 }] });
    const eligible = recs.filter(r => r.status === 'ELIGIBLE');
    expect(recs.slice(0, eligible.length)).toEqual(eligible);
    for (let i = 1; i < eligible.length; i++) {
      expect(eligible[i - 1]!.netBenefitCents).toBeGreaterThanOrEqual(eligible[i]!.netBenefitCents);
    }
  });
});

it.each([
  [1_000_001, 0, 0],
  [0, 0, 1_000_001],
  [0, 500_000, 500_001],
])('bloqueia comparação acima do limite com tributáveis %i e outros rendimentos %i + %i', (taxable, own, other) => {
  const compare = (amount: number) => planTaxes({
    base: { ...base, taxableIncomeCents: 59_000_000, otherIncomeCents: own },
    dependentCandidates: [{ label: 'Teste', taxableIncomeCents: taxable, otherIncomeCents: amount, withholdingCents: 0 }],
  }).find(r => r.id === 'dependente-0');
  expect(compare(other)).toMatchObject({ status: 'NOT_SUPPORTED', savingsCents: 0 });
  if (other > 0) {
    expect(compare(other - 1)?.status).toBe('ELIGIBLE');
    expect(compare(other - 1)?.savingsCents).toBe(compare(0)?.savingsCents);
  }
});

it.each([
  { dependents: 98, withholdingCents: 0, blocked: false },
  { dependents: 99, withholdingCents: 0, blocked: true },
  { dependents: 1, withholdingCents: Number.MAX_SAFE_INTEGER, blocked: true },
])('preserva o plano com $dependents dependentes e retenção $withholdingCents', ({ dependents, withholdingCents, blocked }) => {
  const input = { ...base, dependents };
  const recs = planTaxes({ base: input, dependentCandidates: [{ label: 'Teste', taxableIncomeCents: 0, withholdingCents }] });
  expect(recs.filter(r => r.id !== 'dependente-0')).toEqual(planTaxes({ base: input }));
  const candidate = recs.find(r => r.id === 'dependente-0');
  expect(candidate).toBeDefined();
  expect(candidate?.status === 'NOT_SUPPORTED').toBe(blocked);
  if (blocked) expect(candidate?.savingsCents).toBe(0);
});

it('não recomenda declarar separado quando os dois cenários empatam', () => {
  const candidate = planTaxes({
    base: { calendarYear: 2026, taxableIncomeCents: 0, withholdingCents: 0 },
    dependentCandidates: [{ label: 'Teste', taxableIncomeCents: 0, otherIncomeCents: 0, withholdingCents: 0 }],
  }).find(r => r.id === 'dependente-0');
  expect(candidate).toMatchObject({
    title: 'Teste: mesmo imposto nos dois cenários', status: 'NO_BENEFIT', savingsCents: 0,
  });
});
