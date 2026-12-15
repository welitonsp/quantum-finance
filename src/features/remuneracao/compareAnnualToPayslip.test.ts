import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';
import { compareAnnualToPayslip } from './compareAnnualToPayslip';

const cents = (n: number) => n as Centavos;
const totals = { gross: cents(500000), discounts: cents(100000), net: cents(400000) };
const annual: AnnualPayroll = {
  year: '2031', totals, months: [{ ...totals, payment: null }],
  rubrics: [
    { nature: 'Provento', code: '900001', description: 'P', months: [cents(500000)], total: cents(500000) },
    { nature: 'Desconto', code: '900002', description: 'D1', months: [cents(50000)], total: cents(50000) },
    { nature: 'Desconto', code: '900002', description: 'D2', months: [cents(50000)], total: cents(50000) },
    { nature: 'Desconto', code: '900003', description: 'Sem valor', months: [null], total: cents(0) },
  ],
};
const monthly: RhnetPreview = { ...totals, reference: '2031-01', items: [
  { nature: 'Desconto', code: '900002', description: 'D diferente', quantity: null, cents: cents(50000) },
  { nature: 'Provento', code: '900001', description: 'P diferente', quantity: null, cents: cents(500000) },
  { nature: 'Desconto', code: '900002', description: 'D repetido', quantity: null, cents: cents(50000) },
] };

describe('conferência entre ficha anual e contracheque', () => {
  it('exige confirmação e competência dentro do ano', () => {
    expect(compareAnnualToPayslip(annual, monthly, false).status).toBe('unconfirmed');
    expect(compareAnnualToPayslip(annual, { ...monthly, reference: '2032-01' }, true).status).toBe('outside-year');
    expect(compareAnnualToPayslip(annual, { ...monthly, reference: '2031-13' }, true).status).toBe('outside-year');
  });
  it('confere valores mesmo com outra ordem e descrições', () => {
    expect(compareAnnualToPayslip(annual, monthly, true)).toMatchObject({ status: 'match', totals });
  });
  it('mantém divergentes duas parcelas e uma linha de mesmo total', () => {
    const combined = [{ ...monthly.items[0]!, cents: cents(100000) }, monthly.items[1]!];
    expect(compareAnnualToPayslip(annual, { ...monthly, items: combined }, true)).toMatchObject({
      status: 'different', totalsMatch: true, differences: [{ code: '900002', nature: 'Desconto' }],
    });
  });
  it('não equipara linha ausente a zero ou diferença de um centavo', () => {
    const extra = { ...monthly.items[0]!, code: '900003', cents: cents(0) };
    expect(compareAnnualToPayslip(annual, { ...monthly, items: [...monthly.items, extra] }, true)).toMatchObject({
      status: 'different', differences: [{ code: '900003', nature: 'Desconto' }],
    });
    expect(compareAnnualToPayslip(annual, { ...monthly, net: cents(399999) }, true)).toMatchObject({
      status: 'different', totalsMatch: false,
    });
  });
  it('não confirma documento sem rubricas do mês', () => {
    expect(compareAnnualToPayslip({ ...annual, rubrics: [] }, monthly, true).status).toBe('unavailable');
  });
});
