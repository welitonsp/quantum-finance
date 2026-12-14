import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';

export const deductionCategories = {
  health: 'Saúde',
  payrollLoan: 'Consignado',
  pension: 'Previdência',
  taxes: 'Tributos',
  other: 'Outros descontos',
} as const;

export type DeductionCategory = keyof typeof deductionCategories;
export type DeductionChoices = Readonly<Record<string, DeductionCategory | undefined>>;

type Group = {
  code: string;
  descriptions: string[];
  cents: Centavos;
  category: DeductionCategory | null;
};

export function reviewPayrollDeductions(
  preview: Pick<RhnetPreview, 'discounts' | 'items'>,
  choices: DeductionChoices,
) {
  const groups = new Map<string, Group>();
  let total = 0;
  for (const item of preview.items) {
    if (item.nature !== 'Desconto') continue;
    total += item.cents;
    if (!/^\d{6}$/.test(item.code) || !Number.isSafeInteger(item.cents) ||
      item.cents < 0 || !Number.isSafeInteger(total)) return null;
    const group = groups.get(item.code);
    if (group) {
      group.cents = (group.cents + item.cents) as Centavos;
      if (!group.descriptions.includes(item.description)) group.descriptions.push(item.description);
    } else {
      const category = choices[item.code];
      groups.set(item.code, {
        code: item.code, descriptions: [item.description], cents: item.cents,
        category: category && Object.prototype.hasOwnProperty.call(deductionCategories, category) ? category : null,
      });
    }
  }
  if (total !== preview.discounts) return null;
  const rows = [...groups.values()];
  const subtotals = new Map<DeductionCategory, Centavos>();
  let pending = 0;
  for (const row of rows) {
    if (!row.category) { pending++; continue; }
    subtotals.set(row.category, ((subtotals.get(row.category) ?? 0) + row.cents) as Centavos);
  }
  return { rows, subtotals: [...subtotals], pending };
}
