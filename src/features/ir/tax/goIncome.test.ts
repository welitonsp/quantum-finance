import { describe, expect, it } from 'vitest';
import { AmbiguousIncomeSignError, parseIncomeFiles } from './goIncome';

const plan = 'Plano de Saúde - IPASGO - CNPJ 00.000.000/0001-00 ***120,50';
const portal = 'Os valores relativos ao Plano de Saúde-Ipasgo poderão ser obtidos no Portal do Beneficiário';
function sample(year: number, extra = plan) {
  return `Exercício de ${year + 1} | Ano-Calendário de ${year}
    1. Fonte Pagadora 11.111.111/0001-00
    2. Pessoa Física Beneficiária CPF 000.000.000-00
    3. Rendimentos Tributáveis ***50.000,00 ***5.000,00 ***0,00 ***0,00 ***900,50
    4. Rendimentos Isentos ***0,00 ***0,00 3. Diárias e ajudas de custo ***123,00 ${'***0,00 '.repeat(6)}
    5. Rendimentos Sujeitos à Tributação Exclusiva ***999,00 ***12,20
    6. Rendimentos Recebidos Acumuladamente ${'***0,00 '.repeat(6)}
    7. Informações Complementares ${extra}
    8. Responsável`;
}

describe('Informe de rendimentos de Goiás', () => {
  it('preserva os dois CNPJs do plano e separa IRRF do 13º', () => {
    const [row] = parseIncomeFiles([sample(2023, plan + ' ' + plan.replace('0001-00', '0002-00'))]);
    expect(row).toMatchObject({ year: 2023, exercise: 2024, healthTotal: 24100, withheld: 90050,
      netBonus: 99900, bonusWithheld: 1220, allowances: 12300, taxable: 5000000 });
    expect(row?.health).toHaveLength(2);
    expect(JSON.stringify(row)).not.toContain('000.000.000-00');
  });
  it('ordena cinco exercícios e diferencia ausência de valor de zero', () => {
    const rows = parseIncomeFiles([sample(2021), sample(2023), sample(2025, portal), sample(2022), sample(2024, plan.replace('120,50', '0,00'))]);
    expect(rows.map(r => r.year)).toEqual([2025, 2024, 2023, 2022, 2021]);
    expect(rows[0]).toMatchObject({ healthTotal: null, portal: true });
    expect(rows[1]?.healthTotal).toBe(0);
  });
  it('recusa duplicação por ano ou plano', () => {
    expect(() => parseIncomeFiles([sample(2021), sample(2021)])).toThrow();
    expect(() => parseIncomeFiles([sample(2021, plan + ' ' + plan)])).toThrow();
  });
  it('recusa fontes ou titulares misturados', () => {
    for (const id of ['000.000.000-00', '11.111.111/0001-00']) {
      expect(() => parseIncomeFiles([sample(2021), sample(2022).replace(id, '2' + id.slice(1))])).toThrow();
    }
  });
  it.each(['11.111.111/0001-00', '000.000.000-00', '00.000.000/0001-00'])(
    'distingue repetição de ambiguidade no mesmo quadro (%s)', id => {
      const raw = sample(2021);
      expect(parseIncomeFiles([raw.replace(id, id + ' ' + id)])).toEqual(parseIncomeFiles([raw]));
      expect(() => parseIncomeFiles([raw.replace(id, id + ' 2' + id.slice(1))])).toThrow();
    });
  it.each(['***2,0', '***123,00X'])('recusa lote com campo extra malformado %s', extra => {
    const invalid = sample(2022).replace('***900,50', '***900,50 ' + extra);
    expect(() => parseIncomeFiles([sample(2021), invalid])).toThrow();
  });
  it.each([',01', '.01', 'X', '-', '/2', '%', '+'])('recusa valor com sufixo inesperado %s', suffix => {
    expect(() => parseIncomeFiles([sample(2021).replace('***900,50', '***900,50' + suffix)])).toThrow();
  });
  it.each([',01', '.01', '1', '10,00', '%', '-', '+', '−'])(
    'recusa continuação ambígua em outra célula (%s)', suffix => {
      expect(() => parseIncomeFiles([sample(2021).replace('***900,50', '***900,50 ' + suffix)])).toThrow();
    });
  it.each(['-***900,50', '−***900,50', '(***900,50 )', '***900,50 -10,00', '***900,50 1.000,00'])(
    'recusa sinal ou segundo valor monetário sem marcador (%s)', token => {
      expect(() => parseIncomeFiles([sample(2021).replace('***900,50', token)])).toThrow();
    });
  it.each(['- ', '−\u00a0', '(\n'])('recusa sinal em célula separada no início do quadro (%s)', prefix => {
    const raw = sample(2021);
    for (const value of ['***50.000,00', '***999,00', '***120,50', '***900,50']) {
      expect(() => parseIncomeFiles([raw.replace(value, prefix + value)])).toThrow(AmbiguousIncomeSignError);
    }
  });
  it('recusa exercício inconsistente, quadro ausente ou valor perdido', () => {
    for (const part of ['2022', '7. Informações', '***900,50']) {
      expect(() => parseIncomeFiles([sample(2021).replace(part, '')])).toThrow();
    }
  });
});
