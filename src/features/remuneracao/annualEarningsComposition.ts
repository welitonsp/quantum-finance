import type { AnnualPayroll } from './parseRhnetAnnual';

export const earningTypes = ['regular', 'benefit', 'extra', 'occasional', 'decimo', 'pending'] as const;
export type EarningType = (typeof earningTypes)[number];
export type EarningChoices = Readonly<Partial<Record<number, EarningType>>>;

export const emptyEarningTotals = (): Record<EarningType, bigint> => ({
  regular: 0n, benefit: 0n, extra: 0n, occasional: 0n, decimo: 0n, pending: 0n,
});

export function annualEarningsComposition(payroll: AnnualPayroll, month: number | null, choices: EarningChoices) {
  const expected = month === null ? payroll.totals.gross : payroll.months[month]?.gross;
  if (expected === undefined) return null;
  const totals = emptyEarningTotals();
  const rows = payroll.rubrics.flatMap((row, index) => {
    if (row.nature !== 'Provento') return [];
    const value = month === null ? row.total : row.months[month];
    if (value === null || value === undefined) return [];
    const choice = choices[index];
    const type = choice && earningTypes.includes(choice) ? choice : 'pending';
    totals[type] += BigInt(value);
    return [{ index, code: row.code, description: row.description, value, type }];
  });
  const gross = Object.values(totals).reduce((sum, value) => sum + value, 0n);
  return gross === BigInt(expected) ? { totals, rows, gross } : null;
}

export const earningTypeLabels: Readonly<Record<EarningType, string>> = {
  regular: 'Remuneração fixa',
  benefit: 'Benefícios recorrentes',
  extra: 'Rendimentos variáveis',
  occasional: 'Pagamentos eventuais',
  decimo: '13º salário',
  pending: 'A classificar',
};

export type EarningClassification = Readonly<{ choices: EarningChoices; suggested: ReadonlySet<number> }>;
export const emptyEarningClassification: EarningClassification = { choices: {}, suggested: new Set() };

export const earningTypeOf = (choices: EarningChoices, index: number): EarningType => {
  const choice = choices[index];
  return choice && earningTypes.includes(choice) ? choice : 'pending';
};

export const foldRubric = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
// A composição descreve a frequência do provento. A tributação é avaliada separadamente.
export const decimoNames = /(?<!\bART(?:IGO)?\.?|\bLEI|\bINC(?:ISO)?\.?)(?:^|[^\d/])(?<!\d[.,])13(?![.,]\d)(?:º|ª|O)?(?![\d/])(?!\s*(?:(?:ANOS?|DIAS?|HORAS?|MES(?:ES)?)\b|%))|DECIMO TERCEIRO|NATALINA/;
export const isAc4 = (description: string) => /\bAC\s*[-–—]?\s*4\b/.test(foldRubric(description));
const ac5 = /\bAC\s*[-–—]?\s*5\b/;
const food = /\b(?:AUX(?:ILIO)?|VALE)[. -]+ALIM(?:ENTACAO)?\b/;
const benefitNames = /\bAUX(?:ILIO)?[. -]+TRANSPORTE\b|\bSALARIO[ -]FAMILIA\b/;
const occasionalNames = /FERIAS|\b1\/3\b|RETROATIV|ABONO PECUNIARIO|PREMIO|\bPLR\b|PARTICIPACAO NOS LUCROS|\bATRASAD|\bDIFERENCA|FARDAMENTO/;
const variableNames = /\bEXTRA(?:S|ORDINARI[OA]S?)?\b|\bDIARIAS?\b/;
const regularNames = /VENCIMENTO|SUBSIDIO|\bSOLDO\b|\bSALARIO\b|ANUENIO|QUINQUENIO|TRIENIO|ABONO (?:DE )?PERMANENCIA/;
const reversal = /\b(?:ESTORN|DEVOL|CANCEL|REEMBOLS|RESTITU|RESSARC)\w*/;

export function isAc5(description: string, code?: string) {
  const name = foldRubric(description);
  return (code === '100667' || ac5.test(name)) && !isAc4(name) &&
    !decimoNames.test(name) && !/\b(?:SUBSIDIO|VENCIMENTOS?|SALARIO|SOLDO|IRRF|PREVIDENCIA)\b/.test(name);
}

export function proventoLabel(row: { code: string; description: string; nature?: string }) {
  return row.nature !== 'Desconto' && isAc5(row.description, row.code)
    ? 'Vale-alimentação (AC5) · ' + row.description : row.description;
}

export function suggestEarningType(description: string, code?: string): Exclude<EarningType, 'pending'> | null {
  const name = foldRubric(description);
  if (reversal.test(name)) return null;
  const meal = isAc5(name, code);
  const service = isAc4(name);
  if ((code === '100667' || ac5.test(name)) && !meal) return null;
  if (service && (decimoNames.test(name) || /\b(?:SUBSIDIO|SALARIO|VENCIMENTOS?|IRRF|PREVIDENCIA|SPSM)\b/.test(name))) return null;
  if (decimoNames.test(name)) return 'decimo';
  if (occasionalNames.test(name)) return 'occasional';
  if (service) return 'extra';
  if (meal || food.test(name) || benefitNames.test(name)) return 'benefit';
  if (variableNames.test(name)) return 'extra';
  if (/INDENIZ|AJUDAS? DE CUSTO/.test(name)) return 'occasional';
  if (regularNames.test(name)) return 'regular';
  return null;
}

export function automaticEarningType(row: AnnualPayroll['rubrics'][number]) {
  if (row.nature !== 'Provento' || row.total < 0 || row.months.some(n => (n ?? 0) < 0)) return null;
  return suggestEarningType(row.description, row.code);
}

// Preenche só as rubricas de provento ainda sem escolha; nunca troca o que a pessoa escolheu.
export function suggestEarningClassification(payroll: AnnualPayroll, current: EarningClassification): EarningClassification {
  const choices: Partial<Record<number, EarningType>> = { ...current.choices };
  const suggested = new Set(current.suggested);
  payroll.rubrics.forEach((row, index) => {
    if (choices[index] !== undefined) return;
    const type = automaticEarningType(row);
    if (!type) return;
    choices[index] = type;
    suggested.add(index);
  });
  return { choices, suggested };
}

export function annualEarningsByMonth(payroll: AnnualPayroll, choices: EarningChoices) {
  return payroll.months.map((_, month) => {
    const result = annualEarningsComposition(payroll, month, choices);
    return { month, totals: result?.totals ?? null };
  });
}
