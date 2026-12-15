import { comparePayrollSnapshots } from './compareRhnetPayslips';
import type { AnnualPayroll } from './parseRhnetAnnual';

export function compareAnnualPayroll(payroll: AnnualPayroll, first: number, second: number) {
  const month = (i: number) => Number.isInteger(i) && i >= 0 && i < 12 ? payroll.months[i] : undefined;
  const a = month(first);
  const b = month(second);
  if (!a || !b) return { status: 'unavailable-month' } as const;
  const snapshot = (i: number, net: typeof a.net) => ({
    reference: `${payroll.year}-${String(i + 1).padStart(2, '0')}`,
    net,
    items: payroll.rubrics.flatMap(({ code, description, nature, months }) => {
      const cents = months[i];
      return cents === null || cents === undefined ? [] : [{ code, description, nature, cents, quantity: null }];
    }),
  });

  // As duas competências vêm da mesma ficha conferida, não de PDFs independentes.
  return comparePayrollSnapshots(snapshot(first, a.net), snapshot(second, b.net));
}
