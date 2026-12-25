import { describe, expect, it } from 'vitest';
import { addStatement, compareStatement, parseIncomeStatement, suggestTarget } from './incomeStatement';

// Modelo da Receita com dados fictícios. Rótulo à esquerda e valor à direita, na mesma altura.
export const STATEMENT: Array<[string, string?]> = [
  ['Exercício de 2027 Ano-calendário de 2026'],
  ['1. Fonte Pagadora Pessoa Jurídica ou Pessoa Física'], ['CNPJ/CPF 11.111.111/0001-11'],
  ['2. Pessoa Física Beneficiária dos Rendimentos'], ['CPF 000.000.000-00'],
  ['3. Rendimentos Tributáveis, Deduções e Imposto sobre a Renda Retido na Fonte'],
  ['1. Total dos rendimentos (inclusive férias)', '48.000,00'], ['2. Contribuição previdenciária oficial', '4.000,00'],
  ['3. Contribuição a entidades de previdência complementar, pública ou'], ['privada, e a fundos (Fapi) (preencher também o quadro 7)', '0,00'],
  ['4. Pensão alimentícia (preencher também o quadro 7)', '0,00'], ['5. Imposto sobre a renda retido na fonte', '1.200,50'],
  ['4. Rendimentos Isentos e Não Tributáveis'], ['1. Parcela isenta', '0,00'],
  ['5. Rendimentos Sujeitos à Tributação Exclusiva (rendimento líquido)'],
  ['1. Décimo terceiro salário', '3.600,00'], ['2. Imposto sobre a renda retido na fonte sobre 13º salário', '90,00'], ['3. Outros', '10,00'],
  ['6. Rendimentos Recebidos Acumuladamente'], ['7. Informações Complementares'],
];
const cells = (rows = STATEMENT) => [rows.flatMap(([label, value], i) => [
  { text: label, x: 10, y: -i * 12 }, ...(value ? [{ text: value, x: 400, y: -i * 12 - 1 }] : [])])];
const edit = (from: string, to: string) => cells(STATEMENT.map(([l, v]) => [l.replace(from, to), v] as [string, string?]));

describe('informe de rendimentos no modelo da Receita', () => {
  const read = parseIncomeStatement(cells());

  it('lê os quadros 3 e 5, com rótulo em duas linhas', () => {
    expect(read).toMatchObject({ year: 2026, payerId: '11.111.111/0001-11', values: {
      taxableCents: 4_800_000, officialPensionCents: 400_000, withholdingCents: 120_050, decimoCents: 360_000, decimoWithholdingCents: 9_000 } });
  });

  it.each([
    ['linha sem valor', cells(STATEMENT.map(([l, v]) => (l.startsWith('5. Imposto') ? [l] : [l, v]) as [string, string?]))],
    ['dois valores na mesma linha', cells(STATEMENT.map(([l, v]) => (l.startsWith('1. Total') ? [`${l} 1,00`, v] : [l, v]) as [string, string?]))],
    ['quadro ausente', edit('6. Rendimentos Recebidos Acumuladamente', '')],
    ['outra ordem de linhas', edit('2. Contribuição previdenciária', '3. Contribuição previdenciária')],
    ['dois informes no mesmo PDF', [...cells(), ...cells()]],
    ['documento qualquer', [[{ text: 'Recibo', x: 0, y: 0 }]]],
  ])('recusa %s', (_name, pages) => {
    expect(() => parseIncomeStatement(pages)).toThrow();
  });

  it('recusa outro ano, outra pessoa e a mesma fonte duas vezes', () => {
    expect(() => addStatement([], read, 2025)).toThrow(/é de 2026/);
    expect(() => addStatement([read], { ...read, payerId: '2', holderId: 'x' }, 2026)).toThrow(/outra pessoa/);
    expect(() => addStatement([read], read, 2026)).toThrow(/Já há/);
    expect(addStatement([read], { ...read, payerId: '2' }, 2026)).toHaveLength(2);
  });

  it('compara com a fonte da tela e sugere a correspondente', () => {
    const none = { taxableCents: 0, withholdingCents: 0, officialPensionCents: 0, decimoCents: 0, decimoWithholdingCents: 0 };
    expect(compareStatement(read, { ...read.values, taxableCents: 4_700_000 }).filter(r => r.difference !== 0)).toMatchObject([{ field: 'taxableCents', difference: 100_000 }]);
    expect(suggestTarget(read, [{ ...none, taxableCents: 1 }, read.values], new Set())).toBe(1);
    expect(suggestTarget(read, [none], new Set())).toBe(0);
    expect(suggestTarget(read, [none], new Set([0]))).toBe(-1);
  });
});
