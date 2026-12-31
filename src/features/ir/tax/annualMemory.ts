import type { PayrollAmounts, PayrollChange } from './payrollForecast';
import { formatBRL } from '../../../shared/types/money';
import type { AnnualResult } from './taxEngine';

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto',
  'setembro', 'outubro', 'novembro', 'dezembro'] as const;

export type ForecastBasis = {
  months: number;
  variable?: PayrollAmounts;
  change?: PayrollChange;
  taxableIncomeCents: number;
  withholdingCents: number;
  officialPensionCents: number;
};

export function annualMemory(result: AnnualResult, pending: readonly string[], forecast?: ForecastBasis) {
  const { best, complete, simplified, calendarYear, fiscalYear, ruleVersion } = result;
  if (!best || !complete || !simplified || !ruleVersion || !fiscalYear || result.status === 'blocked') return null;
  const partial = result.status !== 'complete' || pending.length > 0 || result.missingData.length > 0;
  if (forecast && partial) return null;
  const review = result.highIncomeReview;
  const balance = result.projectedRefundCents ? 'Restituição estimada — ' + formatBRL(result.projectedRefundCents)
    : result.projectedTaxDueCents ? 'Imposto a pagar estimado — ' + formatBRL(result.projectedTaxDueCents)
    : 'Saldo estimado zero';
  return [
    'Quantum Finance • Memória de cálculo do IRPF',
    'Simulação para conferência. Não substitui a declaração oficial.',
    'Ano-calendário ' + calendarYear + ' • Exercício ' + fiscalYear + ' • Regras ' + ruleVersion,
    ...(forecast ? [
      'Cenário de dezembro • ' + forecast.months + ' meses da ficha e ' + (12 - forecast.months) + ' projetados',
      'Por mês previsto — salário tributável ' + formatBRL(forecast.taxableIncomeCents)
        + ', IR retido ' + formatBRL(forecast.withholdingCents) + ', previdência oficial ' + formatBRL(forecast.officialPensionCents)
        + (forecast.change && forecast.change.fromMonth - 1 > forecast.months ? ' (até ' + MONTHS[forecast.change.fromMonth - 2] + ')' : ''),
      ...(forecast.change ? [
        'A partir de ' + MONTHS[forecast.change.fromMonth - 1] + ' — salário tributável ' + formatBRL(forecast.change.taxableIncomeCents)
          + ', IR retido ' + formatBRL(forecast.change.withholdingCents)
          + ', previdência oficial ' + formatBRL(forecast.change.officialPensionCents),
      ] : []),
      ...(forecast.variable ? [
        'Extras futuros somados uma vez — renda ' + formatBRL(forecast.variable.taxableIncomeCents)
          + ', IR retido ' + formatBRL(forecast.variable.withholdingCents)
          + ', previdência oficial ' + formatBRL(forecast.variable.officialPensionCents),
      ] : []),
      'Sem repetir extras já pagos ou 13º. Demais deduções e antecipações mantidas.',
    ] : ['Ajuste com os dados informados, sem projetar meses futuros.']),
    partial ? 'Resultado parcial • saldo anual omitido. Confira as pendências.' : balance,
    'Cobertura do ajuste anual • modelos completo e simplificado. Não apura regimes separados em bolsa ou ganho de capital.',
    'Tributáveis do ajuste — ' + formatBRL(result.taxableIncomeCents),
    'Retenção compensável — ' + formatBRL(result.eligibleWithholdingCents),
    'Antecipações — ' + formatBRL(result.eligiblePrepaymentsCents),
    'Separado do ajuste • 13º informado ' + formatBRL(result.exclusive.decimoCents)
      + ' e retenção ' + formatBRL(result.exclusive.decimoWithholdingCents),
    ...(review ? [
      '', 'Conferência de altas rendas',
      'Exclusões informadas — ' + formatBRL(review.excludedIncomeCents),
      'Imposto definitivo informado sem o 13º — ' + formatBRL(review.definitiveTaxCents),
      'Retenção sobre dividendos — ' + formatBRL(review.dividendWithholdingCents),
      ...(best.minimumTax ? [
        'O imposto definitivo e o IR do 13º já estão juntos no cálculo do complemento.',
        'A retenção sobre dividendos é considerada depois do complemento. Não a some às antecipações do ajuste.',
      ] : ['Sem cálculo de complemento. Os valores de imposto e retenção deste bloco não entraram no saldo.']),
    ] : []),
    ...[complete, simplified].flatMap(option => [
      '',
      (option.model === 'complete' ? 'Modelo completo' : 'Modelo simplificado')
        + (option.model === best.model ? ' • selecionado na simulação' : ''),
      ...option.calculationTrace.map(t => t.step + ' — ' + formatBRL(t.valueCents) + ' • ' + t.detail),
      'Imposto apurado no modelo — ' + formatBRL(option.assessedTaxCents + (option.minimumTax?.additionalCents ?? 0)),
    ]),
    '', 'Pendências e avisos',
    ...new Set([...pending, ...result.missingData, ...result.warnings]),
    ...(!partial && !result.warnings.length ? ['Sem avisos do cálculo.'] : []),
    '', 'Referências das regras',
    ...result.legalReferences.map(r => r.ruleId + ' • ' + r.norm + ', ' + r.provision + ' • verificação ' + r.verifiedOn + ' • ' + r.url),
  ].join('\r\n');
}
