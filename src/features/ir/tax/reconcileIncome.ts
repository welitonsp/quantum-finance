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
    ['IPASGO', report.healthTotal, payroll.ipasgoCents, report.portal
      ? 'Consulte o Portal do Beneficiário do IPASGO. O informe não traz o valor.'
      : 'Confira os CNPJs e o demonstrativo por beneficiário do IPASGO.'],
  ];
  const exempt = payroll.exemptBreakdown;
  if (exempt !== undefined) {
    checks.push(
      ['Diárias e ajudas de custo · 4.3', report.allowances, exempt?.allowances,
        'Confira AC4, outras diárias e ajudas de custo nos meses pagos. O informe reúne essas verbas.'],
      ['Demais isentos · quadro 4', report.otherExempt, exempt?.other,
        'Revise os outros itens do quadro 4 sem repetir as diárias e ajudas de custo.'],
    );
  }
  const pending = [...payroll.missingData];
  if (report.hasRra) pending.push('Confira os rendimentos acumulados do quadro 6 separadamente.');
  if (exempt === null) pending.push('Revise os proventos e estornos antes de comparar os isentos.');
  const items = checks.map(([label, document, monthly, action]) => ({
    label, document, monthly, action,
    difference: document === null || monthly === undefined ? null : document - monthly,
  }));
  return {
    items,
    differences: items.filter(item => item.difference !== null && item.difference !== 0).length,
    unavailable: items.filter(item => item.difference === null).length,
    pending,
    months: payroll.monthsToCheck ?? [],
  };
}


export type DocumentReview = {
  year: number;
  differences: number;
  unavailable: number;
  partial: boolean;
  actions: string[];
};

/** O consultor recebe só o diagnóstico do confronto original, sem PDF, CPF, CNPJ ou rubricas. */
export function reviewForConsultant(year: number, result: NonNullable<ReturnType<typeof reconcileIncome>>): DocumentReview {
  return {
    year, differences: result.differences, unavailable: result.unavailable,
    partial: result.pending.length > 0 || result.months.length > 0 || result.differences > 0 || result.unavailable > 0,
    actions: [...result.items.filter(i => i.difference !== null && i.difference !== 0),
      ...result.items.filter(i => i.difference === null)].map(i => i.action).concat(result.pending),
  };
}
