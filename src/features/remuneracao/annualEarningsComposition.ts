import type { AnnualPayroll } from './parseRhnetAnnual';

export const earningTypes = ['regular', 'extra', 'decimo', 'pending'] as const;
export type EarningType = (typeof earningTypes)[number];
export type EarningChoices = Readonly<Partial<Record<number, EarningType>>>;

export function annualEarningsComposition(payroll: AnnualPayroll, month: number | null, choices: EarningChoices) {
  const expected = month === null ? payroll.totals.gross : payroll.months[month]?.gross;
  if (expected === undefined) return null;
  const totals = { regular: 0n, extra: 0n, decimo: 0n, pending: 0n };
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
  regular: 'Regular',
  extra: 'Extra',
  decimo: '13º salário',
  pending: 'Não classificado',
};

export type EarningClassification = Readonly<{ choices: EarningChoices; suggested: ReadonlySet<number> }>;
export const emptyEarningClassification: EarningClassification = { choices: {}, suggested: new Set() };

export const earningTypeOf = (choices: EarningChoices, index: number): EarningType => {
  const choice = choices[index];
  return choice && earningTypes.includes(choice) ? choice : 'pending';
};

export const foldRubric = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
// Sugestões conservadoras pelo nome da rubrica. Nunca entram sozinhas: a pessoa pede e confere.
export const decimoNames = /(?<!\bART(?:IGO)?\.?|\bLEI|\bINC(?:ISO)?\.?)(?:^|[^\d/])(?<!\d[.,])13(?![.,]\d)(?:º|ª|O)?(?![\d/])(?!\s*(?:(?:ANOS?|DIAS?|HORAS?|MES(?:ES)?)\b|%))|DECIMO TERCEIRO|NATALINA/;
export const isAc4 = (description: string) => /\bAC\s*[-–—]?\s*4\b/.test(foldRubric(description));
const extraNames = /FERIAS|\b1\/3\b|\bEXTRA|DIARIA|RETROATIV|INDENIZ|AJUDA DE CUSTO|ABONO PECUNIARIO|PREMIO|\bPLR\b|PARTICIPACAO NOS LUCROS|\bATRASAD|\bDIFERENCA/;
const regularNames = /VENCIMENTO|SUBSIDIO|\bSOLDO\b|\bSALARIO\b|ANUENIO|QUINQUENIO|TRIENIO|ABONO (?:DE )?PERMANENCIA/;

export function suggestEarningType(description: string): Exclude<EarningType, 'pending'> | null {
  const name = foldRubric(description);
  if (decimoNames.test(name)) return 'decimo';
  if (isAc4(name) || extraNames.test(name)) return 'extra';
  if (regularNames.test(name)) return 'regular';
  return null;
}

// Preenche só as rubricas de provento ainda sem escolha; nunca troca o que a pessoa escolheu.
export function suggestEarningClassification(payroll: AnnualPayroll, current: EarningClassification): EarningClassification {
  const choices: Partial<Record<number, EarningType>> = { ...current.choices };
  const suggested = new Set(current.suggested);
  payroll.rubrics.forEach((row, index) => {
    if (row.nature !== 'Provento' || earningTypeOf(choices, index) !== 'pending') return;
    const type = suggestEarningType(row.description);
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
