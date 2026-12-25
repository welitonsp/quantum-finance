import { expect, it } from 'vitest';
import { computeAnnualAdjustment, type AnnualInput } from './taxEngine';
import { planTaxes } from './taxPlanning';
import { buildFilingGuide } from './filingGuide';

const income = { calendarYear: 2026, taxableIncomeCents: 12_000_000, withholdingCents: 0 };
const pgbl = (base: AnnualInput) => planTaxes({ base }).find(item => item.id === 'pgbl');

it('HT05: aplica o art. 11, § 5º sem exigir contribuição atual nem idade mínima', () => {
  const base: AnnualInput = { ...income, receivesOfficialRetirementOrPension: true,
    contributesToOfficialPension: false, privatePensionCents: 500_000 };
  const result = computeAnnualAdjustment(base);
  expect(result.status).toBe('complete');
  expect(result.complete?.deductionsCents).toBe(500_000);
  expect(pgbl(base)?.outlayCents).toBe(940_000);
  expect(buildFilingGuide(base, result).sections.flatMap(s => s.checks)
    .some(c => c.text.includes('só é dedutível'))).toBe(false);
});

it('HT05: 120.000 menos 22.847,76 isentos, teto de 11.658,27 e saldo de 6.658,27', () => {
  const base = { ...income, retirement65: { incomeCents: 6_000_000, months: 12 },
    contributesToOfficialPension: true, privatePensionCents: 500_000 };
  expect(pgbl(base)?.outlayCents).toBe(665_827);
  expect(pgbl({ ...base, privatePensionCents: 1_165_827 })?.outlayCents).toBe(0);
  expect(computeAnnualAdjustment({ ...base, privatePensionCents: 1_800_000 })
    .complete?.deductionsCents).toBe(1_165_827);
});

it('HT05: idade ou desconto de regime não confirmado não autorizam PGBL', () => {
  const base = { ...income, retirement65: { incomeCents: 6_000_000, months: 12 },
    officialPensionCents: 700_000, contributesToOfficialPension: false, privatePensionCents: 500_000 };
  expect(pgbl(base)?.status).toBe('NEEDS_DATA');
  expect(computeAnnualAdjustment(base).complete?.deductionsCents).toBe(700_000);
  expect(pgbl({ ...income, retirement65: base.retirement65 })?.status).toBe('NEEDS_DATA');
});

it('HT05: a contribuição do candidato não habilita o aporte do titular', () => {
  const base = { ...income, privatePensionCents: 500_000 };
  const joint = planTaxes({ base, dependentCandidates: [
    { label: 'Candidato', taxableIncomeCents: 0, withholdingCents: 0, officialPensionCents: 2_000_000 },
  ] }).find(item => item.id.startsWith('dependent'));
  // Sem comprovação do titular a simulação permanece parcial e a comparação fica indisponível.
  expect(joint).toMatchObject({ status: 'NOT_SUPPORTED', savingsCents: 0 });
});

it('não considera uma rubrica positiva como comprovação da contribuição qualificada do titular', () => {
  const base: AnnualInput = { ...income, officialPensionCents: 1, privatePensionCents: 500_000 };
  expect(computeAnnualAdjustment(base).status).toBe('partial');
  expect(computeAnnualAdjustment(base).complete?.deductionsCents).toBe(1);
});
