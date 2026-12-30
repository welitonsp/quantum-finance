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

import { splitExempt } from '../../remuneracao/goPayroll';
import { canSimulatePayroll, type AnnualTaxSummary } from '../../remuneracao/annualTaxSummary';
import type { AnnualInput } from './taxEngine';

export interface PayrollTaxPrefill {
  input: AnnualInput;
  missingData: string[];
  forecastHistory?: AnnualTaxSummary['forecastHistory'];
  incompleteYear?: boolean;
  /** Outras fontes salvas no mesmo ano, que não entraram nestes valores. */
  otherSources?: number;
  ipasgoCents?: number;
  /** Apenas a decomposição dos isentos, em centavos. Total já incluído em otherIncomeCents. */
  exemptBreakdown?: ReturnType<typeof splitExempt>;
  monthsToCheck?: number[];
  contributions?: AnnualTaxSummary['contributions'];
  hasPendingDiscounts?: boolean;
}

function cents(value: bigint, field: string): number {
  if (value < 0n || value > BigInt(Number.MAX_SAFE_INTEGER)) throw new RangeError(`${field} fora do intervalo`);
  return Number(value);
}

export function prefillFromPayrollSummary(summary: AnnualTaxSummary): PayrollTaxPrefill | null {
  const calendarYear = Number(summary.year);
  if (!canSimulatePayroll(summary) || !/^20\d{2}$/.test(summary.year)) return null;
  const d = summary.deductions;
  const hasPendingDiscounts = d.pending !== 0n || summary.pendingDeductions > 0;
  const missingData: string[] = [];
  const coverage = summary.savedCoverage;
  const monthsToCheck = summary.monthsToCheck ?? [];
  if (monthsToCheck.length && (!coverage || coverage.months === 12)) missingData.push('Há competências sem valores ou sem liberação. Confira a ficha antes de concluir o ajuste.');
  const plans = summary.rows.filter(row => row.type === 'health' && /\bIPASGO\b/i.test(row.description));
  const ipasgo = plans.reduce((total, row) => total + BigInt(row.value), 0n);
  if (coverage && coverage.months < 12) missingData.push(`Apenas ${coverage.months} de 12 meses salvos. Confira o informe anual da fonte.`);
  if (summary.income.pending !== 0n || summary.pendingIncome > 0) {
    missingData.push('Há rendimentos da ficha ainda sem classificação (tributável ou isento): ficaram fora da base.');
  }
  if (summary.earnings.unclassified !== 0n) {
    missingData.push('Há proventos sem tipo (regular, extra ou 13º) na Composição dos proventos.');
  }
  if (hasPendingDiscounts) {
    missingData.push('Há descontos da ficha ainda a revisar: ficaram fora do imposto retido e das deduções.');
  }
  return {
    input: {
      calendarYear,
      otherIncomeCents: cents(summary.income.exempt, 'rendimentos isentos'),
      unclassifiedIncomeCents: cents(summary.income.pending, 'rendimentos a revisar'),
      taxableIncomeCents: cents(summary.income.taxable, 'rendimentos tributáveis'),
      withholdingCents: cents(d.withheld, 'imposto retido'),
      // A ficha agrega regimes diferentes, inclusive o SPSM. O titular confirma a condição.
      contributesToOfficialPension: false,
      officialPensionCents: cents(d.officialPension, 'previdência oficial'),
      privatePensionCents: cents(d.privatePension, 'previdência complementar'),
      healthCents: cents(d.health, 'saúde'),
      alimonyCents: cents(d.alimony, 'pensão alimentícia'),
      exclusive: {
        decimoCents: cents(summary.earnings.decimo, '13º'),
        decimoWithholdingCents: cents(d.withheldDecimo, 'imposto retido sobre o 13º'),
      },
    },
    missingData, monthsToCheck,
    ...(hasPendingDiscounts ? { hasPendingDiscounts } : {}),
    ...(summary.contributions ? { contributions: summary.contributions } : {}),
    exemptBreakdown: summary.pendingIncome || summary.income.pending !== 0n || summary.earnings.unclassified !== 0n
      ? null : splitExempt(summary),
    ...(summary.forecastHistory && (!coverage || (coverage.sources === 1 && coverage.months === summary.forecastHistory.length))
      ? { forecastHistory: summary.forecastHistory } : {}),
    incompleteYear: (coverage?.months ?? 12) < 12 || monthsToCheck.length > 0,
    ...(coverage && coverage.sources > 1 ? { otherSources: coverage.sources - 1 } : {}),
    ...(plans.length && ipasgo >= 0n && ipasgo <= BigInt(Number.MAX_SAFE_INTEGER) ? { ipasgoCents: Number(ipasgo) } : {}),
  };
}
