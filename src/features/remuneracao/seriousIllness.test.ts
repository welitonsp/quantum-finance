import { describe, it, expect } from 'vitest';
import { emptyIncomeTaxClassification } from './annualTaxSummary';
import { applySeriousIllness, seriousIllnessEligibility } from './seriousIllness';

describe('IR-007b · moléstia grave guiada e restrita', () => {
  it('pergunta passo a passo', () => {
    expect(seriousIllnessEligibility({ kind: null, officialReport: null, reportValid: null }).eligible).toBeNull();
    expect(seriousIllnessEligibility({ kind: 'reform', officialReport: null, reportValid: null }).eligible).toBeNull();
    expect(seriousIllnessEligibility({ kind: 'reform', officialReport: true, reportValid: null }).eligible).toBeNull();
  });

  it('ativa nunca é elegível, mesmo com laudo', () => {
    const r = seriousIllnessEligibility({ kind: 'active', officialReport: true, reportValid: true });
    expect(r).toMatchObject({ eligible: false });
    expect(applySeriousIllness(emptyIncomeTaxClassification, r, [0, 1])).toBe(emptyIncomeTaxClassification);
  });

  it('sem laudo oficial ou fora da validade não é elegível', () => {
    expect(seriousIllnessEligibility({ kind: 'retirement', officialReport: false, reportValid: null })).toMatchObject({ eligible: false });
    expect(seriousIllnessEligibility({ kind: 'retirement', officialReport: true, reportValid: false })).toMatchObject({ eligible: false });
  });

  it('reforma cita o inciso XIV; pensão, o XXI', () => {
    expect(seriousIllnessEligibility({ kind: 'reform', officialReport: true, reportValid: true })).toMatchObject({ eligible: true, basis: expect.stringContaining('art. 6º, XIV') });
    expect(seriousIllnessEligibility({ kind: 'pension', officialReport: true, reportValid: true })).toMatchObject({ eligible: true, basis: expect.stringContaining('art. 6º, XXI') });
  });

  it('marca só os proventos escolhidos, nunca todos', () => {
    const ok = seriousIllnessEligibility({ kind: 'retirement', officialReport: true, reportValid: true });
    const current = { choices: { 0: 'taxable' as const, 1: 'taxable' as const, 2: 'taxable' as const }, suggested: new Set([1]) };
    const next = applySeriousIllness(current, ok, [1]);
    expect(next.choices).toEqual({ 0: 'taxable', 1: 'exempt', 2: 'taxable' });
    expect(next.suggested.has(1)).toBe(false);
    expect(applySeriousIllness(current, ok, [])).toBe(current);
  });
});
