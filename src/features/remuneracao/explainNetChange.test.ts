// P15 · R7b: por que o líquido mudou. Dados fictícios.
import { expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { explainNetChange } from './explainNetChange';

const c = (n: number) => n as Centavos;
type Line = [code: string, description: string, cents: number, nature?: 'Desconto'];
function sheet(reference: string, lines: Line[]) {
  const items = lines.map(([code, description, cents, nature]) => ({ code, description, quantity: null, cents: c(cents), nature: nature ?? 'Provento' as const }));
  const sum = (kind: string) => items.filter(i => i.nature === kind).reduce((t, i) => t + i.cents, 0);
  return { reference, items, gross: c(sum('Provento')), discounts: c(sum('Desconto')), net: c(sum('Provento') - sum('Desconto')) };
}

it('separa regular, extra, 13º e descontos, e a soma dos grupos é a diferença do líquido', () => {
  const older = sheet('2030-11', [['1', 'VENCIMENTO', 5000], ['8', 'EMPRESTIMO FICTICIO', 300, 'Desconto'], ['9', 'PREVIDENCIA', 500, 'Desconto']]);
  const newer = sheet('2030-12', [['1', 'VENCIMENTO', 5200], ['2', 'HORA EXTRA', 400], ['3', '13º SALARIO', 2500], ['4', 'GRATIFICACAO X', 70], ['9', 'PREVIDENCIA', 620, 'Desconto']]);
  const change = explainNetChange(older, newer)!;
  expect(change.groups.map(g => [g.kind, g.impact])).toEqual([['regular', 200], ['extra', 400], ['decimo', 2500], ['other', 70], ['deductions', 180]]);
  expect(change.groups.reduce((t, g) => t + g.impact, 0)).toBe(change.delta);
  expect(change.goneDeductions).toEqual(['EMPRESTIMO FICTICIO']);
  expect(change.gap).toBe(1);
});

it('recusa ordem trocada, mês igual e folha que não fecha', () => {
  const a = sheet('2030-11', [['1', 'VENCIMENTO', 5000]]);
  const b = sheet('2030-12', [['1', 'VENCIMENTO', 5000]]);
  expect(explainNetChange(b, a)).toBeNull();
  expect(explainNetChange(a, a)).toBeNull();
  expect(explainNetChange(a, { ...b, net: c(1) })).toBeNull();
  expect(explainNetChange(a, b)).toMatchObject({ delta: 0, groups: [], impacts: [] });
});

it('distingue outro código com o mesmo nome de uma ausência sem juntar os valores', () => {
  const older = sheet('2030-12', [['1', 'VENCIMENTO', 5000], ['9', 'Previdência', 500, 'Desconto']]);
  const newer = sheet('2031-01', [['1', 'VENCIMENTO', 5000], ['8', ' PREVIDENCIA ', 400, 'Desconto']]);
  const change = explainNetChange(older, newer)!;
  expect(change.similarDeductions).toEqual(['Previdência']);
  expect(change.goneDeductions).toEqual([]);
  expect(change.impacts).toHaveLength(2);
  expect(change.delta).toBe(100);
});

it('um provento de mesmo nome não representa continuidade do desconto', () => {
  const older = sheet('2030-12', [['1', 'VENCIMENTO', 5000], ['9', 'Ajuste', 500, 'Desconto']]);
  const newer = sheet('2031-01', [['1', 'VENCIMENTO', 5000], ['8', 'Ajuste', 400]]);
  expect(explainNetChange(older, newer)?.goneDeductions).toEqual(['Ajuste']);
});
