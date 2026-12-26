import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import { buildSpendingPace } from './spendingPace';

const tx = (date: string, value_cents: number, extra: Partial<Transaction> = {}): Transaction => ({
  id: `${date}-${value_cents}`, description: 'Compra', type: 'saida', category: 'Outros', schemaVersion: 2, date, value_cents, ...extra,
} as Transaction);

describe('buildSpendingPace', () => {
  it('acumula até hoje e compara com o mesmo dia do mês anterior', () => {
    const pace = buildSpendingPace([
      tx('2026-12-01', 1000), tx('2026-12-10', 500), tx('2026-12-20', 9999),
      tx('2026-11-05', 700), tx('2026-11-25', 800),
    ], 12, 2026, '2026-12-10')!;
    expect(pace.current).toHaveLength(10);
    expect(pace.totalCents).toBe(1500);
    expect(pace.previousSameDayCents).toBe(700);
    expect(pace.differenceCents).toBe(800);
    expect(pace.previous[29]).toBe(1500);
  });

  it('segue a regra das Saídas do mês', () => {
    const pace = buildSpendingPace([
      tx('2026-12-01', 1000), tx('2026-12-01', 5000, { type: 'entrada' }), tx('2026-12-01', 6000, { type: 'transferencia' }),
      tx('2026-12-01', 7000, { category: 'Investimento' }), tx('2026-12-01', 8000, { paidInvoiceMonth: '2026-11' }),
      tx('2026-12-01', 300, { isDeleted: true }),
    ], 12, 2026, '2026-12-05')!;
    expect(pace.totalCents).toBe(1000);
    expect(pace.differenceCents).toBeNull();
  });

  it('mês fechado compara os dois meses inteiros, inclusive na virada do ano', () => {
    const pace = buildSpendingPace([tx('2026-01-31', 100), tx('2025-12-31', 40)], 1, 2026, '2026-03-10')!;
    expect(pace).toMatchObject({ isCurrentMonth: false, throughDay: 31, totalCents: 100, previousSameDayCents: 40, differenceCents: 60 });
    const feb = buildSpendingPace([tx('2026-02-28', 100), tx('2026-01-31', 40)], 2, 2026, '2026-03-10')!;
    expect(feb.previousSameDayCents).toBe(40);
  });

  it('dia 31 contra um mês de 30 dias usa o último dia', () => {
    expect(buildSpendingPace([tx('2026-12-31', 100), tx('2026-11-30', 40)], 12, 2026, '2026-12-31')!.previousSameDayCents).toBe(40);
  });

  it('não inventa mês futuro nem mês sem gasto', () => {
    expect(buildSpendingPace([tx('2026-12-01', 100)], 1, 2027, '2026-12-10')).toBeNull();
    expect(buildSpendingPace([], 12, 2026, '2026-12-10')).toBeNull();
  });
});
