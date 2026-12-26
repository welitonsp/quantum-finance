import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Transaction } from '../../../shared/types/transaction';
import { buildNonMonthly, shiftMonth } from './nonMonthly';

let seq = 0;
function tx(date: string, cents: number, category = 'Mercado', extra: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return { id: `n${seq}`, date, type: 'saida', value_cents: cents as Centavos, category, schemaVersion: 2, ...extra } as Transaction;
}

const TODAY = '2026-12-24';
/** Mercado R$ 1.000 todo mês de dez/25 a nov/26. */
function base(): Transaction[] {
  return Array.from({ length: 12 }, (_, i) => tx(`${shiftMonth('2025-12', i)}-10`, 100_000));
}

describe('buildNonMonthly', () => {
  it('precisa de pelo menos 6 meses com lançamentos', () => {
    const rows = Array.from({ length: 5 }, (_, i) => tx(`${shiftMonth('2026-07', i)}-10`, 100_000));
    expect(buildNonMonthly(rows, TODAY)).toBeNull();
  });

  it('acha os picos de uma categoria e sugere quanto separar por mês', () => {
    const rows = [
      ...base(),
      tx('2025-12-15', 300_000, 'Presentes'),
      tx('2026-01-12', 250_000, 'Educação'),
      tx('2026-05-12', 10_000, 'Educação'),
    ];
    const r = buildNonMonthly(rows, TODAY)!;
    expect(r.window).toHaveLength(12);
    expect(r.items.map(i => [i.category, i.extraCents, i.spikes.map(s => s.month)])).toEqual([
      ['Presentes', 300_000, ['2025-12']],
      ['Educação', 250_000, ['2026-01']],
    ]);
    expect(r.extraCents).toBe(550_000);
    // 5.500 / 12 = 458,33 → sobe para R$ 460
    expect(r.monthlyReserveCents).toBe(46_000);
    expect(r.items.find(i => i.category === 'Mercado')).toBeUndefined();
  });

  it('mostra os próximos meses que pesaram um ano antes', () => {
    const rows = [...base(), tx('2025-12-15', 300_000, 'Presentes'), tx('2026-01-12', 250_000, 'Educação')];
    const r = buildNonMonthly(rows, TODAY)!;
    expect(r.upcoming).toEqual([
      { month: '2026-12', basedOn: '2025-12', extraCents: 300_000, categories: ['Presentes'] },
      { month: '2027-01', basedOn: '2026-01', extraCents: 250_000, categories: ['Educação'] },
    ]);
  });

  it('não conta pagamento de fatura, transferência, aplicação nem mês de hoje', () => {
    const rows = [
      ...base(),
      tx('2026-03-10', 900_000, 'Pagamento de Fatura'),
      tx('2026-03-11', 900_000, 'Contas da Casa', { invoiceWithoutDetail: true, paidInvoiceMonth: '2026-02' }),
      tx('2026-03-12', 900_000, 'Investimento'),
      tx('2026-03-13', 900_000, 'Mercado', { type: 'transferencia' } as Partial<Transaction>),
      tx('2026-12-02', 900_000, 'Lazer'),
    ];
    const r = buildNonMonthly(rows, TODAY)!;
    expect(r.items).toEqual([]);
    expect(r.monthlyReserveCents).toBe(0);
  });

  it('pico em mais da metade dos meses é gasto do dia a dia', () => {
    const rows = [
      ...base(),
      ...Array.from({ length: 7 }, (_, i) => tx(`${shiftMonth('2026-01', i)}-20`, 50_000, 'Lazer')),
    ];
    expect(buildNonMonthly(rows, TODAY)!.items.find(i => i.category === 'Lazer')).toBeUndefined();
  });

  it('meses sem extrato não contam como gasto zero e a reserva vale para um ano', () => {
    const rows = [
      ...Array.from({ length: 6 }, (_, i) => tx(`${shiftMonth('2026-06', i)}-10`, 100_000)),
      tx('2026-07-15', 120_000, 'Saúde'),
    ];
    const r = buildNonMonthly(rows, TODAY)!;
    expect(r.window).toHaveLength(6);
    expect(r.items[0]).toMatchObject({ category: 'Saúde', normalCents: 0, extraCents: 120_000 });
    // 1.200 em 6 meses → 2.400 no ano → 200 por mês
    expect(r.monthlyReserveCents).toBe(20_000);
  });
});

describe('buildNonMonthly — gasto que começou agora', () => {
  it('vários picos só nos últimos meses não contam como gasto de época', () => {
    const rows = [
      ...base(),
      tx('2026-09-10', 300_000, 'Alimentação'),
      tx('2026-10-10', 300_000, 'Alimentação'),
      tx('2026-11-10', 300_000, 'Alimentação'),
      tx('2026-01-12', 250_000, 'Educação'),
    ];
    const r = buildNonMonthly(rows, TODAY)!;
    expect(r.items.map(i => i.category)).toEqual(['Educação']);
  });
});
