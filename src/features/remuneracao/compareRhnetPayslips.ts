import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';

type Item = RhnetPreview['items'][number];
type Impact = Pick<Item, 'code' | 'description' | 'nature'> & { impact: Centavos };

const safeCents = (value: bigint): Centavos | null => {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number as Centavos : null;
};

type PayrollSnapshot = Pick<RhnetPreview, 'reference' | 'net' | 'items'>;

export function compareRhnetPayslips(first: RhnetPreview, second: RhnetPreview, confirmed: boolean) {
  if (first.reference === second.reference) return { status: 'same-month' } as const;
  if (!confirmed) return { status: 'unconfirmed' } as const;
  return comparePayrollSnapshots(first, second);
}

export function comparePayrollSnapshots(first: PayrollSnapshot, second: PayrollSnapshot) {
  if (first.reference === second.reference) return { status: 'same-month' } as const;
  const [older, newer] = first.reference < second.reference ? [first, second] : [second, first];

  const collect = (preview: PayrollSnapshot) => {
    const groups = new Map<string, Omit<Impact, 'impact'> & { sum: bigint }>();
    for (const { code, description, nature, cents } of preview.items) {
      const key = `${nature}:${code}`;
      const existing = groups.get(key);
      if (existing) {
        groups.set(key, {
          ...existing,
          sum: existing.sum + BigInt(cents),
          description: existing.description === description ? description : `Rubrica ${code}`,
        });
      } else groups.set(key, { code, description, nature, sum: BigInt(cents) });
    }
    return groups;
  };

  const olderItems = collect(older);
  const newerItems = collect(newer);
  const impacts: Impact[] = [];
  let sum = 0n;
  for (const key of new Set([...olderItems.keys(), ...newerItems.keys()])) {
    const oldItem = olderItems.get(key);
    const newItem = newerItems.get(key);
    const item = newItem ?? oldItem;
    if (!item) continue;
    const amountDelta = (newItem?.sum ?? 0n) - (oldItem?.sum ?? 0n);
    const signed = item.nature === 'Desconto' ? -amountDelta : amountDelta;
    sum += signed;
    if (signed === 0n) continue;
    const impact = safeCents(signed);
    if (impact === null) return { status: 'inconsistent' } as const;
    impacts.push({ code: item.code, description: item.description, nature: item.nature, impact });
  }
  const delta = safeCents(BigInt(newer.net) - BigInt(older.net));
  if (delta === null || sum !== BigInt(delta)) return { status: 'inconsistent' } as const;
  impacts.sort((a, b) => Math.abs(b.impact) - Math.abs(a.impact) || a.code.localeCompare(b.code));
  return { status: 'ready', older: older.reference, newer: newer.reference, delta, impacts } as const;
}
