import { describe, it, expect } from 'vitest';
import { taxDeductionTypes } from './annualTaxSummary';
import { deductionBasis, incomeBasis } from './taxBasis';

describe('IR-004b · fundamento ao lado do tipo sugerido', () => {
  it('cada tipo de desconto tem fundamento oficial ou fica "a revisar"', () => {
    for (const type of taxDeductionTypes) {
      const basis = deductionBasis(type);
      if (basis) expect(basis.url).toMatch(/^https:\/\/www\.planalto\.gov\.br\//);
    }
    expect(deductionBasis('health')?.provision).toBe('art. 8º, II, a');
    expect(deductionBasis('withheldDecimo')?.provision).toContain('art. 700, III');
    expect(deductionBasis('other')).toBeNull();
    expect(deductionBasis('pending')).toBeNull();
  });

  it('provento tributável cita art. 3º, § 4º; isento só com inciso certo', () => {
    expect(incomeBasis('VENCIMENTO', 'taxable')?.provision).toContain('art. 3º, § 4º');
    expect(incomeBasis('DIÁRIA DE VIAGEM', 'exempt')?.provision).toContain('art. 6º, II');
    expect(incomeBasis('AJUDA DE CUSTO', 'exempt')?.provision).toContain('art. 6º, XX');
    expect(incomeBasis('AUXILIO ALIMENTACAO', 'exempt')).toBeNull();
    expect(incomeBasis('INDENIZACAO', 'exempt')).toBeNull();
    expect(incomeBasis('QUALQUER', 'pending')).toBeNull();
  });
});
