import { describe, expect, it } from 'vitest';
import { parseRhnetPayslip, RhnetReadError, type Cell } from './readRhnetPayslip';

function fixture({ missing = false, ambiguous = false } = {}): Cell[][] {
  const row = (y: number, ...cols: [number, string][]) => cols.map(([x, text]) => ({ x, y, text }));
  return [[
    ...row(700, [610, 'Referência']), ...row(688, [610, 'Janeiro/2037']),
    ...row(590, [113, 'PROVENTOS / DESCONTOS'], [410, 'QTDE'], [778, 'VALOR']),
    ...row(570, [38, '910001 Rubrica fictícia de provento']),
    ...row(564, [416, '1'], [770, '5.000,00']),
    ...row(538, [38, '920001 Desconto de exemplo que começa antes da quebra']),
    ...row(532, [416, '2 de 6'], [770, '400,00']),
    ...row(520, [36, 'DESCONTO']),
  ], [
    ...(!missing ? row(760, [38, '920002 Outro desconto fictício'], [416, '1'], [770, '600,00']) : []),
    ...(ambiguous ? row(755, [770, '600,00']) : []),
    ...row(700, [38, 'OUTRO VALOR'], [231, 'Rendimentos'], [423, 'Descontos'], [616, 'Liquido']),
    ...row(686, [38, '9.000,00'], [231, '5.000,00'], [423, '1.000,00'], [616, '4.000,00']),
    ...row(650, [38, 'BASE FICTÍCIA'], [770, '9.999,99']),
  ]];
}

describe('impressão do RHNet em duas páginas', () => {
  it('confere rubricas quebradas e a continuação sem cabeçalho, mantendo totais exatos', () => {
    const result = parseRhnetPayslip(fixture());
    expect(result).toMatchObject({ reference: '2037-01', gross: 500000, discounts: 100000, net: 400000 });
    expect(result.items.map(row => [row.code, row.nature, row.cents])).toEqual([
      ['910001', 'Provento', 500000], ['920001', 'Desconto', 40000], ['920002', 'Desconto', 60000],
    ]);
  });
  it('não completa valores ausentes ou ambíguos', () => {
    expect(() => parseRhnetPayslip(fixture({ missing: true }))).toThrow(RhnetReadError);
    expect(() => parseRhnetPayslip(fixture({ ambiguous: true }))).toThrow(RhnetReadError);
  });
});
