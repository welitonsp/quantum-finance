import type { AnnualPayroll } from './parseRhnetAnnual';
import { annualEarningsComposition, type EarningChoices } from './annualEarningsComposition';
import { formatPayrollReportMoney } from './annualPayrollReport';

export const taxDeductionTypes = [
  'withheld', 'withheldDecimo', 'officialPension', 'privatePension', 'health', 'alimony', 'other', 'pending',
] as const;
export type TaxDeductionType = (typeof taxDeductionTypes)[number];
export type TaxDeductionChoices = Readonly<Partial<Record<number, TaxDeductionType>>>;
export type TaxClassification = Readonly<{ choices: TaxDeductionChoices; suggested: ReadonlySet<number> }>;
export const emptyTaxClassification: TaxClassification = { choices: {}, suggested: new Set() };

export const taxDeductionLabels: Readonly<Record<TaxDeductionType, string>> = {
  withheld: 'Imposto retido (exceto 13º)',
  withheldDecimo: 'Imposto retido sobre o 13º',
  officialPension: 'Previdência oficial',
  privatePension: 'Previdência complementar',
  health: 'Plano ou assistência de saúde',
  alimony: 'Pensão alimentícia',
  other: 'Outros descontos',
  pending: 'Descontos a revisar',
};

export const taxDeductionTypeOf = (choices: TaxDeductionChoices, index: number): TaxDeductionType => {
  const choice = choices[index];
  return choice && taxDeductionTypes.includes(choice) ? choice : 'pending';
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
const decimo = /(?:^|[^\d/])13(?:º|ª|O)?(?![\d/])|DECIMO TERCEIRO|NATALINA/;
const withheld = /\bIRRF\b|\bI\.? ?R\.? ?R\.? ?F\b|\bIR\b|\bI\.R\.|IMPOSTO (?:DE )?RENDA/;
const alimony = /PENSAO ALIMENT|ALIMENTOS/;
const privatePension = /FUNPRESP|PREVCOM|PREV(?:IDENCIA)? COMPLEMENTAR|PREVIDENCIA PRIVADA/;
const health = /IPASGO|PLANO DE SAUDE|ASSIST(?:ENCIA)? (?:MEDICA|A SAUDE|SAUDE)|\bSAUDE\b|ODONTO|UNIMED/;
const officialPension = /GOIASPREV|\bSPSM\b|PROTECAO SOCIAL|PREVIDENCIA|CONTRIB(?:UICAO)?\.? PREV|\bRPPS\b|\bINSS\b|\bPREV\b|PREVIDENCIARI/;
const other = /EMPRESTIMO|CONSIG|CARTAO|MENSALIDADE|ASSOCIA|SEGURO|SINDICA|FALTA|ADIANTAMENTO/;

// Sugestão conservadora pelo nome da rubrica de desconto; a pessoa confere antes de usar.
export function suggestTaxDeductionType(description: string): Exclude<TaxDeductionType, 'pending'> | null {
  const name = fold(description);
  if (withheld.test(name)) return decimo.test(name) ? 'withheldDecimo' : 'withheld';
  if (alimony.test(name)) return 'alimony';
  if (privatePension.test(name)) return 'privatePension';
  if (health.test(name)) return 'health';
  if (officialPension.test(name)) return 'officialPension';
  if (other.test(name)) return 'other';
  return null;
}

export function suggestTaxClassification(payroll: AnnualPayroll, current: TaxClassification): TaxClassification {
  const choices: Partial<Record<number, TaxDeductionType>> = { ...current.choices };
  const suggested = new Set(current.suggested);
  payroll.rubrics.forEach((row, index) => {
    if (row.nature !== 'Desconto' || taxDeductionTypeOf(choices, index) !== 'pending') return;
    const type = suggestTaxDeductionType(row.description);
    if (!type) return;
    choices[index] = type;
    suggested.add(index);
  });
  return { choices, suggested };
}

export function annualTaxSummary(payroll: AnnualPayroll, earnings: EarningChoices, deductions: TaxDeductionChoices) {
  const composition = annualEarningsComposition(payroll, null, earnings);
  if (!composition) return null;
  const totals = Object.fromEntries(taxDeductionTypes.map(type => [type, 0n])) as Record<TaxDeductionType, bigint>;
  const rows = payroll.rubrics.flatMap((row, index) => {
    if (row.nature !== 'Desconto') return [];
    const type = taxDeductionTypeOf(deductions, index);
    totals[type] += BigInt(row.total);
    return [{ index, code: row.code, description: row.description, value: row.total, type }];
  });
  const discounts = Object.values(totals).reduce((sum, value) => sum + value, 0n);
  if (discounts !== BigInt(payroll.totals.discounts)) return null;
  const decimoTotal = composition.totals.decimo;
  return {
    year: payroll.year,
    earnings: { withoutDecimo: composition.gross - decimoTotal, decimo: decimoTotal, unclassified: composition.totals.pending },
    deductions: totals,
    rows,
    pendingDeductions: rows.filter(row => row.type === 'pending' && row.value !== 0).length,
  };
}

export type AnnualTaxSummary = NonNullable<ReturnType<typeof annualTaxSummary>>;

const plain = (cents: bigint) => formatPayrollReportMoney(cents).replace(/^(-?)R\$ /, '$1').replace(/\./g, '');

// Só rótulos fixos e totais: nenhuma descrição de rubrica, nome ou documento.
export function annualTaxSummaryCsv(summary: AnnualTaxSummary) {
  if (!/^20\d{2}$/.test(summary.year)) return null;
  const lines: [string, bigint][] = [
    ['Rendimentos sem o 13º', summary.earnings.withoutDecimo],
    ['13º salário', summary.earnings.decimo],
    ...taxDeductionTypes.map(type => [taxDeductionLabels[type], summary.deductions[type]] as [string, bigint]),
  ];
  return ['Ano-calendário;Item;Valor na ficha (BRL)', ...lines.map(([label, value]) => `${summary.year};${label};${plain(value)}`)]
    .join('\r\n') + '\r\n';
}
