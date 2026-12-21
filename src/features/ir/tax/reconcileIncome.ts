import type { PayrollTaxPrefill } from './fromPayrollSummary';
import type { parseIncomeFiles } from './goIncome';

type Report = ReturnType<typeof parseIncomeFiles>[number];

export function reconcileIncome(report: Report, payroll: PayrollTaxPrefill | undefined, confirmed: boolean) {
  if (!payroll || payroll.input.calendarYear !== report.year || !confirmed) return null;
  const sheet = payroll.input;
  const checks: [string, number | null, number | undefined, string][] = [
    ['Tributáveis com férias', report.taxable, sheet.taxableIncomeCents, 'Revise férias e a classificação dos proventos.'],
    ['Previdência oficial', report.official, sheet.officialPensionCents, 'Confira contribuições oficiais e estornos.'],
    ['IRRF anual sem 13º', report.withheld, sheet.withholdingCents, 'Separe o imposto retido sobre o 13º.'],
    ['Previdência complementar e Fapi', report.privatePension, sheet.privatePensionCents, 'Confira os informes dos planos e as rubricas da folha.'],
    ['Pensão alimentícia', report.alimony, sheet.alimonyCents, 'Revise os descontos de pensão na folha.'],
    ['IRRF do 13º', report.bonusWithheld, sheet.exclusive?.decimoWithholdingCents, 'Confira a folha específica do 13º.'],
    ['IPASGO', report.healthTotal, payroll.ipasgoCents, 'Confira os CNPJs e o demonstrativo por beneficiário.'],
  ];
  const items = checks.map(([label, document, monthly, action]) => ({
    label, document, monthly, action,
    difference: document === null || monthly === undefined ? null : document - monthly,
  }));
  return {
    items,
    differences: items.filter(item => item.difference !== null && item.difference !== 0).length,
    unavailable: items.filter(item => item.difference === null).length,
    pending: payroll.missingData,
    months: payroll.monthsToCheck ?? [],
  };
}
