import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { annualPayrollCsv, annualPayrollReport, formatPayrollReportMoney } from './annualPayrollReport';

const cents = (n: number) => n as Centavos;
const rubrics: AnnualPayroll['rubrics'] = [
  { code: '000001', description: 'Vencimento de exemplo', nature: 'Provento', months: [cents(500000), cents(510000)], total: cents(1010000) },
  { code: '000002', description: 'Desconto Saúde fictício', nature: 'Desconto', months: [cents(100000), cents(5000)], total: cents(105000) },
  { code: '000002', description: 'Outro desconto fictício', nature: 'Desconto', months: [null, cents(0)], total: cents(0) },
];
const fixture = { rubrics, year: '2031', months: [], totals: { gross: cents(1010000), discounts: cents(105000), net: cents(905000) } };
const full = { month: null, nature: 'all', search: '' } as const;

describe('relatório de rubricas da ficha anual', () => {
  it('confere subtotais anuais e preserva rubricas repetidas', () => {
    const result = annualPayrollReport(fixture, full);
    expect(result).toMatchObject({ gross: 1010000n, discounts: 105000n, net: 905000n });
    expect(result.rows).toHaveLength(3);
  });
  it('distingue valor ausente de zero e restringe competência e natureza', () => {
    const selected = { ...full, month: 0, nature: 'Desconto' } as const;
    expect(annualPayrollReport(fixture, selected).rows).toEqual([expect.objectContaining({ cents: 100000 })]);
    const feb = annualPayrollReport(fixture, { ...selected, month: 1 });
    expect(feb.rows.map(r => r.cents)).toEqual([5000, 0]);
    expect(feb).toMatchObject({ gross: 0n, discounts: 5000n, net: -5000n });
  });
  it('busca por código ou descrição sem depender de acentos e caixa', () => {
    expect(annualPayrollReport(fixture, { ...full, search: ' SAUDE ' }).rows).toHaveLength(1);
    expect(annualPayrollReport(fixture, { ...full, search: '000002' }).rows).toHaveLength(2);
  });
  it('exporta só linhas filtradas, sem descrições nem outros campos da fonte', () => {
    const csv = annualPayrollCsv(fixture, { ...full, month: 1, search: '000002' });
    expect(csv?.split('\r\n')).toEqual(['Período;Código da rubrica;Natureza;Valor na ficha (BRL)', '2031-02;000002;Desconto;50,00', '2031-02;000002;Desconto;0,00', '']);
    expect(annualPayrollCsv(fixture, { ...full, search: 'nenhum' })).toBeNull();
    expect(annualPayrollCsv(fixture, { ...full, month: 12 })).toBeNull();
    const invalid = { ...fixture, rubrics: [{ ...rubrics[0]!, code: '=expressão' }] };
    expect(annualPayrollCsv(invalid, full)).toBeNull();
  });
  it('formata os centavos sem perda por arredondamento', () => {
    expect(formatPayrollReportMoney(-9007199254740991n)).toBe('-R$ 90.071.992.547.409,91');
  });
});
