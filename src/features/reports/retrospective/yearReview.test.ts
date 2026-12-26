import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Transaction } from '../../../shared/types/transaction';
import {
  buildMonthReview, buildYearReview, monthName, reviewMonths, reviewYears, shiftMonth,
} from './yearReview';

let seq = 0;
function tx(date: string, type: 'entrada' | 'saida', cents: number, category = 'Mercado', extra: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return {
    id: `t${seq}`,
    date,
    type,
    value_cents: cents as Centavos,
    category,
    description: `${category} ${seq}`,
    schemaVersion: 2,
    ...extra,
  } as Transaction;
}

const TODAY = '2026-12-24';

describe('shiftMonth / monthName', () => {
  it('anda pelos meses atravessando o ano', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2025-11', 12)).toBe('2026-11');
    expect(monthName('2026-03')).toBe('março');
  });
});

describe('buildYearReview', () => {
  it('soma só os meses fechados com lançamentos e deixa o mês de hoje de fora', () => {
    const rows = [
      tx('2026-01-05', 'entrada', 1_000_000, 'Salário'),
      tx('2026-01-10', 'saida', 1_200_000),
      tx('2026-02-05', 'entrada', 1_000_000, 'Salário'),
      tx('2026-02-10', 'saida', 400_000),
      tx('2026-12-03', 'saida', 90_000),
    ];
    const r = buildYearReview(rows, '2026', TODAY);
    expect(r.months).toEqual(['2026-01', '2026-02']);
    expect(r.incomeCents).toBe(2_000_000);
    expect(r.expenseCents).toBe(1_600_000);
    expect(r.balanceCents).toBe(400_000);
    expect(r.savingsTenths).toBe(200);
    expect(r.monthsInRed).toBe(1);
    expect(r.monthRows.find(m => m.month === '2026-12')?.status).toBe('open');
    expect(r.monthRows.find(m => m.month === '2026-03')?.status).toBe('empty');
    expect(r.bestMonth?.month).toBe('2026-02');
    expect(r.worstMonth?.month).toBe('2026-01');
    expect(r.lastEntryDate).toBe('2026-12-03');
  });

  it('ignora transferência, aplicação, fatura com compras lançadas, excluídos e datas futuras', () => {
    const rows = [
      tx('2026-01-02', 'entrada', 500_000, 'Salário'),
      tx('2026-01-03', 'saida', 100_000),
      tx('2026-01-04', 'saida', 300_000, 'Investimento'),
      tx('2026-01-05', 'saida', 200_000, 'Contas da Casa', { paidInvoiceMonth: '2025-12' }),
      tx('2026-01-06', 'transferencia' as 'saida', 700_000, 'Transferência'),
      tx('2026-01-07', 'saida', 900_000, 'Mercado', { isDeleted: true }),
      tx('2026-01-08', 'saida', 800_000, 'Mercado', { deletedAt: '2026-01-09' }),
      tx('2027-01-02', 'saida', 50_000),
    ];
    const r = buildYearReview(rows, '2026', TODAY);
    expect(r.incomeCents).toBe(500_000);
    expect(r.expenseCents).toBe(100_000);
  });

  it('compara com os mesmos meses do ano anterior quando todos têm lançamentos', () => {
    const rows = [
      tx('2025-01-10', 'entrada', 1_000_000, 'Salário'),
      tx('2025-01-11', 'saida', 300_000, 'Mercado'),
      tx('2025-01-12', 'saida', 100_000, 'Lazer'),
      tx('2026-01-10', 'entrada', 1_100_000, 'Salário'),
      tx('2026-01-11', 'saida', 500_000, 'Mercado'),
      tx('2026-01-12', 'saida', 20_000, 'Lazer'),
    ];
    const r = buildYearReview(rows, '2026', TODAY);
    expect(r.compare).toEqual({
      kind: 'previousYear', months: ['2025-01'], incomeCents: 1_000_000, expenseCents: 400_000, balanceCents: 600_000,
    });
    expect(r.categories.map(c => [c.category, c.cents, c.deltaCents])).toEqual([
      ['Mercado', 500_000, 200_000],
      ['Lazer', 20_000, -80_000],
    ]);
    expect(r.grew.map(c => c.category)).toEqual(['Mercado']);
    expect(r.dropped.map(c => c.category)).toEqual(['Lazer']);
  });

  it('não compara quando falta lançamento em algum dos meses do ano anterior', () => {
    const rows = [
      tx('2025-01-10', 'saida', 300_000),
      tx('2026-01-10', 'saida', 500_000),
      tx('2026-02-10', 'saida', 500_000),
    ];
    const r = buildYearReview(rows, '2026', TODAY);
    expect(r.compare).toBeNull();
    expect(r.categories[0]?.deltaCents).toBeNull();
    expect(r.grew).toEqual([]);
  });

  it('marca o pagamento de fatura sem compras lançadas e o deixa fora de "mudou" e dos maiores gastos', () => {
    const rows = [
      tx('2025-01-10', 'saida', 100_000, 'Pagamento de Fatura'),
      tx('2026-01-10', 'saida', 600_000, 'Pagamento de Fatura'),
      tx('2026-01-11', 'saida', 50_000, 'Lazer'),
      tx('2025-01-11', 'saida', 40_000, 'Lazer'),
    ];
    const r = buildYearReview(rows, '2026', TODAY);
    const invoice = r.categories.find(c => c.category === 'Pagamento de Fatura');
    expect(invoice?.invoiceWithoutDetail).toBe(true);
    expect(invoice?.shareTenths).toBe(923);
    expect(r.grew.map(c => c.category)).toEqual(['Lazer']);
    expect(r.biggest.map(b => b.category)).toEqual(['Lazer']);
  });

  it('lista os 5 maiores gastos do período, do maior para o menor', () => {
    const rows = [100, 700, 300, 900, 200, 800, 50].map((v, i) => tx(`2026-03-${String(i + 1).padStart(2, '0')}`, 'saida', v * 1_000));
    const r = buildYearReview(rows, '2026', TODAY);
    expect(r.biggest.map(b => b.cents)).toEqual([900_000, 800_000, 700_000, 300_000, 200_000]);
  });

  it('para um ano sem mês fechado devolve somas zeradas', () => {
    const r = buildYearReview([tx('2026-12-02', 'saida', 10_000)], '2026', TODAY);
    expect(r.months).toEqual([]);
    expect(r.incomeCents).toBe(0);
    expect(r.savingsTenths).toBeNull();
  });
});

describe('buildMonthReview', () => {
  it('compara o mês com a média dos três meses anteriores que têm lançamentos', () => {
    const rows = [
      tx('2026-08-10', 'saida', 300_000, 'Mercado'),
      tx('2026-09-10', 'saida', 600_000, 'Mercado'),
      tx('2026-10-10', 'saida', 900_000, 'Mercado'),
      tx('2026-11-05', 'entrada', 1_000_000, 'Salário'),
      tx('2026-11-10', 'saida', 1_200_000, 'Mercado'),
    ];
    const r = buildMonthReview(rows, '2026-11', TODAY);
    expect(r.kind).toBe('month');
    expect(r.months).toEqual(['2026-11']);
    expect(r.balanceCents).toBe(-200_000);
    expect(r.monthsInRed).toBe(1);
    expect(r.compare?.kind).toBe('average');
    expect(r.compare?.months).toEqual(['2026-08', '2026-09', '2026-10']);
    expect(r.compare?.expenseCents).toBe(600_000);
    expect(r.categories[0]?.deltaCents).toBe(600_000);
  });

  it('sem meses anteriores não compara', () => {
    const r = buildMonthReview([tx('2026-01-10', 'saida', 100_000)], '2026-01', TODAY);
    expect(r.compare).toBeNull();
  });
});

describe('reviewYears / reviewMonths', () => {
  it('lista anos e meses fechados com lançamentos, do mais novo ao mais antigo', () => {
    const rows = [
      tx('2024-12-10', 'saida', 1_000),
      tx('2025-03-10', 'saida', 1_000),
      tx('2026-01-10', 'saida', 1_000),
      tx('2026-04-10', 'saida', 1_000),
      tx('2026-12-10', 'saida', 1_000),
    ];
    expect(reviewYears(rows, TODAY)).toEqual(['2026', '2025', '2024']);
    expect(reviewMonths(rows, '2026', TODAY)).toEqual(['2026-04', '2026-01']);
    expect(reviewYears([tx('2026-12-10', 'saida', 1_000)], TODAY)).toEqual([]);
  });
});
