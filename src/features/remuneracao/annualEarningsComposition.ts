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
