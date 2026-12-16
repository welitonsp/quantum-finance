/**
 * Remuneração → motor do IR. Converte o resumo anual da ficha (annualTaxSummary) nas
 * entradas do ajuste anual, sem recadastro e sem criar lançamento financeiro.
 *
 * Regras:
 * - Só o que a pessoa classificou entra. Rendimento ou desconto "a revisar" fica de fora
 *   e vira dado faltante: o resultado não pode parecer definitivo.
 * - IRRF do 13º e o próprio 13º ficam na tributação exclusiva, fora do compensável.
 * - Saúde descontada em folha entra como dedução de saúde já preenchida, para a pessoa
 *   confirmar; a mesma despesa não deve ser informada de novo a partir de Movimentações.
 * - "Outros descontos" (consignado, associação…) não são dedutíveis e são ignorados.
 */

import type { AnnualTaxSummary } from '../../remuneracao/annualTaxSummary';
import type { AnnualInput } from './taxEngine';

export interface PayrollTaxPrefill {
  input: AnnualInput;
  missingData: string[];
}

function cents(value: bigint, field: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${field} fora do intervalo`);
  return Number(value);
}

export function prefillFromPayrollSummary(summary: AnnualTaxSummary): PayrollTaxPrefill | null {
  const calendarYear = Number(summary.year);
  if (!/^20\d{2}$/.test(summary.year)) return null;
  const d = summary.deductions;
  const missingData: string[] = [];
  if (summary.income.pending > 0n) {
    missingData.push('Há rendimentos da ficha ainda sem classificação (tributável ou isento): ficaram fora da base.');
  }
  if (summary.earnings.unclassified > 0n) {
    missingData.push('Há proventos sem tipo (regular, extra ou 13º) na Composição dos proventos.');
  }
  if (d.pending > 0n) {
    missingData.push('Há descontos da ficha ainda a revisar: ficaram fora do imposto retido e das deduções.');
  }
  return {
    input: {
      calendarYear,
      taxableIncomeCents: cents(summary.income.taxable, 'rendimentos tributáveis'),
      withholdingCents: cents(d.withheld, 'imposto retido'),
      officialPensionCents: cents(d.officialPension, 'previdência oficial'),
      privatePensionCents: cents(d.privatePension, 'previdência complementar'),
      healthCents: cents(d.health, 'saúde'),
      alimonyCents: cents(d.alimony, 'pensão alimentícia'),
      exclusive: {
        decimoCents: cents(summary.earnings.decimo, '13º'),
        decimoWithholdingCents: cents(d.withheldDecimo, 'imposto retido sobre o 13º'),
      },
    },
    missingData,
  };
}
