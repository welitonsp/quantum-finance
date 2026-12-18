import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { annualPayrollMonths } from './annualPayrollMonths';
import type { AnnualPayroll } from './parseRhnetAnnual';

const c = (n: number) => n as Centavos;
const empty = { gross: c(0), discounts: c(0), net: c(0), payment: null };
function payroll(): AnnualPayroll {
  const months: AnnualPayroll['months'] = Array.from({ length: 12 }, () => ({ ...empty }));
  months[0] = { gross: c(500000), discounts: c(100000), net: c(400000), payment: 'liberado' };
  months[1] = { gross: c(510000), discounts: c(100000), net: c(410000), payment: 'liberado' };
  const none = Array<Centavos | null>(12).fill(null);
  return {
    year: '2031',
    months,
    totals: { gross: c(1010000), discounts: c(200000), net: c(810000) },
    rubrics: [
      { code: '900001', description: 'Base fictícia', nature: 'Provento', months: [c(500000), c(500000), ...none.slice(2)], total: c(1000000) },
      { code: '9000020', description: 'Extra fictício', nature: 'Provento', months: [c(0), c(10000), ...none.slice(2)], total: c(10000) },
      { code: '900003', description: 'Retenção fictícia', nature: 'Desconto', months: [c(100000), c(100000), ...none.slice(2)], total: c(200000) },
    ],
  };
}

describe('meses da ficha anual', () => {
  it('gera uma folha por competência com valores, sem rubricas zeradas', () => {
    const months = annualPayrollMonths(payroll());
    expect(months.map(m => m.reference)).toEqual(['2031-01', '2031-02']);
    expect(months[0]).toEqual({
      reference: '2031-01', gross: 500000, discounts: 100000, net: 400000,
      items: [
        { code: '900001', description: 'Base fictícia', quantity: null, cents: 500000, nature: 'Provento' },
        { code: '900003', description: 'Retenção fictícia', quantity: null, cents: 100000, nature: 'Desconto' },
      ],
    });
    expect(months[1]!.items.map(i => i.code)).toEqual(['900001', '9000020', '900003']);
  });

  it('descarta mês cujos totais não fecham com as rubricas', () => {
    const p = payroll();
    p.months[1] = { ...p.months[1]!, gross: c(510001), net: c(410001) };
    expect(annualPayrollMonths(p).map(m => m.reference)).toEqual(['2031-01']);
  });
});
