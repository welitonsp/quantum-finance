import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { groupAnnualRubrics } from './annualRubrics';

const zero = 0 as Centavos;
const base = { code: '900001', nature: 'Provento', description: 'Salário', total: zero } as const;
const rows = [
  { ...base, months: [null, null] },
  { ...base, months: [null, zero] },
  { ...base, nature: 'Desconto' as const, description: 'Pensão', months: [zero, null] },
];

describe('Rubricas da ficha anual', () => {
  it('preserva zeros e identifica linhas de mesmo código sem renumerar após o filtro', () => {
    const all = groupAnnualRubrics(rows, '', false);
    const filled = groupAnnualRubrics(rows, '900001', true);
    expect(all.Provento).toHaveLength(2);
    expect(all.Provento[0]!.key).not.toBe(all.Provento[1]!.key);
    expect(filled.Provento).toEqual([all.Provento[1]]);
    expect(filled.Desconto).toEqual(all.Desconto);
  });

  it('busca por descrição sem alterar a fonte de dados', () => {
    const result = groupAnnualRubrics(rows, ' PENSÃO ', false);
    expect(result.Desconto.map(row => row.r)).toEqual([rows[2]]);
    expect(result.Provento).toEqual([]);
    expect(rows).toHaveLength(3);
  });
});
