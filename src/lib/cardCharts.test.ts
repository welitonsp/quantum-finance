import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement } from './cardStatement';
import { futureCommitments, invoiceByCategory, invoiceHistory, invoiceMonthLabel } from './cardCharts';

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

  it('soma por categoria, sem estornos, e junta o excesso em "Outras"', () => {
    const [aberta] = build([
      tx('a', { category: 'Mercado', value_cents: 30_000 as Centavos }),
      tx('b', { category: 'Mercado', value_cents: 5_000 as Centavos }),
      tx('c', { category: 'Saúde', value_cents: 20_000 as Centavos }),
      tx('d', { category: 'Lazer', value_cents: 1_000 as Centavos }),
      tx('e', { category: 'Transporte', value_cents: 2_000 as Centavos }),
      tx('f', { category: '', value_cents: 3_000 as Centavos }),
      tx('g', { type: 'entrada', description: 'ESTORNO X', category: 'Mercado', value_cents: 9_999 as Centavos }),
    ]);
    expect(invoiceByCategory(aberta!, 4)).toEqual([
      { category: 'Mercado', cents: 35_000 },
      { category: 'Saúde', cents: 20_000 },
      { category: 'Diversos', cents: 3_000 },
      { category: 'Outras', cents: 3_000 },
    ]);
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
