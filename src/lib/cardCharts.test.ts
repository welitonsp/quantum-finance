import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement } from './cardStatement';
import { futureCommitments, invoiceHistory, invoiceMonthLabel, valueTicks } from './cardCharts';

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: `Compra ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-12-01', cardId: 'card', ...over,
}) as Transaction;
const build = (transactions: Transaction[]) =>
  buildCardStatement({ cardId: 'card', closingDay: 29, dueDay: 10, todayISO: '2026-12-19', transactions });

describe('cardCharts', () => {
  it('rotula a fatura pelo mês do vencimento', () => {
    expect(invoiceMonthLabel({ dueDateISO: '2027-01-10', closingDateISO: '2026-12-29' })).toBe('jan/27');
    expect(invoiceMonthLabel({ dueDateISO: null, closingDateISO: '2026-12-29' })).toBe('dez/26');
  });

  it('histórico vai do mais antigo ao mais novo, sem as futuras, e mantém fatura só com pagamento', () => {
    const invoices = build([
      tx('out', { date: '2026-10-30', value_cents: 40_000 as Centavos }),
      tx('dez', { date: '2026-12-05' }),
      tx('fut', { date: '2027-01-05' }),
      tx('pagSet', { paidInvoiceMonth: '2026-09', value_cents: 50_000 as Centavos }),
    ]);
    expect(invoiceHistory(invoices, '2026-11').map(p => [p.competencia, p.chargesCents, p.paymentsCents, p.purchaseCount])).toEqual([
      ['2026-09', 0, 50_000, 0],
      ['2026-10', 40_000, 0, 1],
      ['2026-11', 10_000, 0, 1],
    ]);
    expect(invoiceHistory(invoices, '2026-11', 2).map(p => p.competencia)).toEqual(['2026-10', '2026-11']);
  });

  it('últimos 12 meses são de calendário: um buraco não puxa fatura velha', () => {
    const invoices = build([
      tx('agora', { date: '2026-12-05' }),
      tx('velha', { date: '2024-12-05' }),
    ]);
    expect(invoiceHistory(invoices, '2026-11').map(p => p.competencia)).toEqual(['2026-11']);
  });

  it('fatura com compras todas estornadas continua no histórico', () => {
    const invoices = build([
      tx('compra', { date: '2026-12-05' }),
      tx('estorno', { date: '2026-12-06', type: 'entrada', description: 'ESTORNO COMPRA' }),
    ]);
    expect(invoiceHistory(invoices, '2026-11')).toEqual([
      expect.objectContaining({ competencia: '2026-11', chargesCents: 0, purchaseCount: 2 }),
    ]);
  });

  it('comprometido futuro vem das parcelas, da fatura mais próxima à mais distante', () => {
    const invoices = build([
      tx('p2', { date: '2027-01-05', value_cents: 7_000 as Centavos }),
      tx('p3', { date: '2027-02-05', value_cents: 7_000 as Centavos }),
    ]);
    expect(futureCommitments(invoices).map(p => [p.label, p.cents])).toEqual([['fev/27', 7_000], ['mar/27', 7_000]]);
  });
});

describe('valueTicks', () => {
  it.each([
    [0, [0, 10_000]], [100_000, [0, 25_000, 50_000, 75_000, 100_000]], [609_384, [0, 200_000, 400_000, 600_000, 800_000]],
    [960_000, [0, 250_000, 500_000, 750_000, 1_000_000]],
  ])('%i cobre o maior valor em passos redondos', (max, ticks) => { expect(valueTicks(max)).toEqual(ticks); });
});
