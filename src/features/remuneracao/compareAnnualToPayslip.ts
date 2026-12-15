import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';

type Item = Pick<RhnetPreview['items'][number], 'code' | 'nature' | 'cents'>;
type Group = Pick<Item, 'code' | 'nature'> & { amounts: number[] };

function collect(items: Item[]) {
  const grouped = new Map<string, Group>();
  for (const { code, nature, cents } of items) {
    const key = `${nature}:${code}`;
    const old = grouped.get(key);
    if (old) old.amounts.push(cents);
    else grouped.set(key, { code, nature, amounts: [cents] });
  }
  return grouped;
}

export function compareAnnualToPayslip(annual: AnnualPayroll, monthly: RhnetPreview, confirmed: boolean) {
  const period = /^(20\d{2})-(0[1-9]|1[0-2])$/.exec(monthly.reference);
  if (period?.[1] !== annual.year) return { status: 'outside-year' } as const;
  if (!confirmed) return { status: 'unconfirmed' } as const;
  const i = Number(period[2]) - 1;
  const current = annual.months[i];
  if (!current) return { status: 'unavailable' } as const;
  const annualRows = annual.rubrics.flatMap(({ code, nature, months }) => {
    const cents = months[i];
    return cents === null || cents === undefined ? [] : [{ code, nature, cents }];
  });
  // Um mês sem linhas não é evidência de uma folha de valor zero.
  if (!annualRows.length || !monthly.items.length) return { status: 'unavailable' } as const;
  const a = collect(annualRows);
  const m = collect(monthly.items);
  const differences: Pick<Group, 'code' | 'nature'>[] = [];
  for (const key of new Set([...a.keys(), ...m.keys()])) {
    const left = a.get(key);
    const right = m.get(key);
    if (left && right && left.amounts.length === right.amounts.length) {
      left.amounts.sort((x, y) => x - y);
      right.amounts.sort((x, y) => x - y);
      if (left.amounts.every((amount, i) => amount === right.amounts[i])) continue;
    }
    const item = left ?? right;
    if (item) differences.push({ code: item.code, nature: item.nature });
  }
  const totalsMatch = current.gross === monthly.gross && current.discounts === monthly.discounts && current.net === monthly.net;
  return totalsMatch && differences.length === 0
    ? { status: 'match', reference: monthly.reference, totals: current } as const
    : { status: 'different', reference: monthly.reference, totalsMatch, differences } as const;
}
