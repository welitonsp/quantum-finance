import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { annualEarningsComposition } from './annualEarningsComposition';

const cents = (n: number) => n as Centavos;
const periods = { gross: cents(0), discounts: cents(0), net: cents(0), payment: null };
const fixture: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Base fictícia', nature: 'Provento', months: [cents(500000), cents(500000)], total: cents(1000000) },
    { code: '900002', description: '13º no texto fictício', nature: 'Provento', months: [null, cents(10000)], total: cents(10000) },
    { code: '900002', description: 'Outro lançamento', nature: 'Provento', months: [cents(0), cents(12000)], total: cents(12000) },
    { code: '900003', description: 'Estorno fictício', nature: 'Provento', months: [cents(-100), cents(0)], total: cents(-100) },
    { code: '900001', description: 'Desconto fictício', nature: 'Desconto', months: [cents(90000), cents(90000)], total: cents(180000) },
  ],
  months: [{ ...periods, gross: cents(499900) }, { ...periods, gross: cents(522000) }],
  totals: { gross: cents(1021900), discounts: cents(180000), net: cents(841900) },
};

describe('composição de proventos da ficha anual', () => {
  it('não deduz o tipo pelo nome da rubrica e não confunde bruto com líquido', () => {
    expect(annualEarningsComposition(fixture, null, {})?.totals).toEqual({
      regular: 0n, extra: 0n, decimo: 0n, pending: 1021900n,
    });
  });
  it('preserva código repetido, zero, lacuna e estorno, sem alterar o bruto', () => {
    const choices = { 0: 'regular', 1: 'extra', 2: 'decimo' } as const;
    expect(annualEarningsComposition(fixture, 1, choices)).toMatchObject({
      gross: 522000n, totals: { regular: 500000n, extra: 10000n, decimo: 12000n, pending: 0n },
    });
    const january = annualEarningsComposition(fixture, 0, choices)!;
    expect(january.rows.map(row => [row.index, row.value])).toEqual([[0, 500000], [2, 0], [3, -100]]);
    expect(january.totals.pending).toBe(-100n);
  });
  it('não apresenta subtotais como completos quando não fecham com o bruto', () => {
    expect(annualEarningsComposition({ ...fixture, totals: { ...fixture.totals, gross: cents(1021901) } }, null, {})).toBeNull();
    expect(annualEarningsComposition(fixture, 12, {})).toBeNull();
  });
});
