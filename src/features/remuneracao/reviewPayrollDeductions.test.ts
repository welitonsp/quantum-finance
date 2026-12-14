import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { reviewPayrollDeductions } from './reviewPayrollDeductions';

const row = (code: string, cents: number, description: string, nature: 'Desconto' | 'Provento' = 'Desconto') =>
  ({ code, cents: cents as Centavos, description, nature, quantity: null });
const preview = {
  discounts: 100000 as Centavos,
  items: [
    row('200001', 500000, 'Salário fictício', 'Provento'),
    row('200001', 25000, 'Titular'), row('200001', 5000, 'Dependente'),
    row('200002', 70000, 'Empréstimo fictício'),
  ],
};

describe('revisão local de rubricas', () => {
  it('agrega o mesmo código sem misturar salário ou ocultar descrições distintas', () => {
    expect(reviewPayrollDeductions(preview, { '200001': 'health' })).toEqual({
      rows: [
        { code: '200001', descriptions: ['Titular', 'Dependente'], cents: 30000, category: 'health' },
        { code: '200002', descriptions: ['Empréstimo fictício'], cents: 70000, category: null },
      ],
      subtotals: [['health', 30000]], pending: 1,
    });
  });

  it('não infere categoria do texto e permite corrigir a escolha', () => {
    expect(reviewPayrollDeductions(preview, {})?.subtotals).toEqual([]);
    expect(reviewPayrollDeductions(preview, { '200001': 'other', '200002': 'other' })?.subtotals)
      .toEqual([['other', 100000]]);
  });

  it('rejeita divergência de um centavo e valor negativo', () => {
    expect(reviewPayrollDeductions({ ...preview, discounts: 100001 as Centavos }, {})).toBeNull();
    expect(reviewPayrollDeductions({ discounts: 0 as Centavos, items: [row('200001', -1, 'A'), row('200002', 1, 'B')] }, {})).toBeNull();
  });

  it('distingue ausência de descontos de documento inconsistente', () => {
    expect(reviewPayrollDeductions({ discounts: 0 as Centavos, items: [] }, {}))
      .toEqual({ rows: [], subtotals: [], pending: 0 });
  });
});
