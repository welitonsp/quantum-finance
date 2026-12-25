import { describe, expect, it } from 'vitest';
import type { Cell } from '../../remuneracao/readRhnetPayslip';
import { parseHousingLoanFiles } from './housingLoan';

// Documento fictício: contrato, CPF e valores inventados.
function sample(year: number, change: Record<string, string> = {}): Cell[] {
  const rows: Record<string, string> = {
    'Número do Contrato': '000000000000-0', CPF: '000.000.000-00', Nome: 'CAIXA ECONOMICA FEDERAL',
    'Ano Base': String(year), Exercício: String(year + 1),
    Amortização: '6.000,00', 'Juros / Correção Monetária': '3.500,50', Seguros: '0,00', 'Taxas + FCVS': '0,00',
    Mora: '0,00', Multa: '0,00', 'Diferença Teórico / Pago': '0,00', 'Total FGHAB': '99,50',
    'Total Pago pelo Mutuário': '9.600,00', 'Total Pago no Exercício (Mutuário)': '9.600,00',
    [`Divida Total em 31/12/${year}`]: '80.000,00', [`Saldo Devedor em 31/12/${year}`]: '80.000,00',
    [`Encargos em Atraso em 31/12/${year}`]: '0,00', ...change,
  };
  const cells = Object.entries(rows).flatMap(([label, value], i): Cell[] => [
    { text: value, x: 400, y: -i * 20 - 1 }, { text: label, x: 20, y: -i * 20 },
  ]);
  // Como no PDF real, a ordem do texto não é a da página.
  return [{ text: 'Extrato do Imposto de Renda', x: 150, y: 40 }, ...cells.reverse()];
}

describe('extrato anual do financiamento', () => {
  it('acha cada valor pela linha do rótulo e ordena do ano mais novo ao mais antigo', () => {
    const rows = parseHousingLoanFiles([sample(2024), sample(2025)]);
    expect(rows.map(r => r.year)).toEqual([2025, 2024]);
    expect(rows[0]).toEqual({
      year: 2025, exercise: 2026, paidCents: 960_000, principalCents: 600_000, interestCents: 350_050,
      otherCents: 9_950, balanceCents: 8_000_000, overdueCents: 0, consistent: true,
    });
    expect(JSON.stringify(rows)).not.toContain('000.000.000-00');
  });

  it('avisa quando as partes não somam o total', () => {
    expect(parseHousingLoanFiles([sample(2025, { Multa: '10,00' })])[0]?.consistent).toBe(false);
  });

  it.each([
    ['outro documento', [[{ text: 'Informe', x: 0, y: 0 }]]],
    ['ano repetido', [sample(2025), sample(2025)]],
    ['contratos diferentes', [sample(2024), sample(2025, { 'Número do Contrato': '111111111111-1' })]],
    ['exercício incoerente', [sample(2025, { Exercício: '2025' })]],
    ['valor ilegível', [sample(2025, { Amortização: '6.00' })]],
  ] as [string, Cell[][]][])('recusa %s', (_, files) => {
    expect(() => parseHousingLoanFiles(files)).toThrow();
  });
});
