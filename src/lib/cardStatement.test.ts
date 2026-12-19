import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement, defaultInvoice } from './cardStatement';
import { projectCardInvoices } from './cardProjection';

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: `Compra ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-12-01', cardId: 'card', ...over,
}) as Transaction;

// Cartão fecha dia 29 e vence dia 10. Hoje: 19/12/2026 → fatura aberta = 2026-11 (29/11 a 28/12).
const base = { cardId: 'card', closingDay: 29, dueDay: 10, todayISO: '2026-12-19' };

describe('buildCardStatement', () => {
  it('põe cada compra na fatura da data dela, respeitando o fechamento', () => {
    const invoices = buildCardStatement({ ...base, transactions: [
      tx('a', { date: '2026-11-28' }),           // antes do fechamento → fatura de outubro (2026-10)
      tx('b', { date: '2026-11-29' }),           // dia do fechamento → já é a aberta (2026-11)
      tx('c', { date: '2026-12-18', value_cents: 5_000 as Centavos }),
    ] });
    expect(invoices.map(i => i.competencia)).toEqual(['2026-11', '2026-10']);
    expect(invoices[0]!.purchases.map(p => p.id)).toEqual(['c', 'b']);
    expect(invoices[0]!.chargesCents).toBe(15_000);
    expect(invoices[0]!.status).toBe('aberta');
    expect(invoices[0]!.startDateISO).toBe('2026-11-29');
    expect(invoices[0]!.closingDateISO).toBe('2026-12-29');
    expect(invoices[0]!.dueDateISO).toBe('2027-01-10');
  });

  it('pagamento abate a fatura que quitou, não a do dia em que foi pago', () => {
    const invoices = buildCardStatement({ ...base, transactions: [
      tx('compra', { date: '2026-10-30', value_cents: 30_000 as Centavos }),
      tx('pag', { date: '2026-11-30', accountId: 'acc', paidInvoiceMonth: '2026-10', value_cents: 30_000 as Centavos }),
    ] });
    const outubro = invoices.find(i => i.competencia === '2026-10')!;
    expect(outubro.paymentsCents).toBe(30_000);
    expect(outubro.netCents).toBe(0);
    expect(outubro.status).toBe('paga');
    expect(outubro.payments.map(p => p.id)).toEqual(['pag']);
  });

  it('distingue paga em parte, a vencer e vencida sem pagamento ligado', () => {
    // Em 05/12 a fatura de outubro já fechou (29/11) e ainda vence em 10/12.
    const invoices = buildCardStatement({ ...base, todayISO: '2026-12-05', transactions: [
      tx('set', { date: '2026-09-30', value_cents: 20_000 as Centavos }),
      tx('pagSet', { paidInvoiceMonth: '2026-09', value_cents: 5_000 as Centavos }),
      tx('ago', { date: '2026-08-30' }),
      tx('out', { date: '2026-10-30' }),
    ] });
    const status = Object.fromEntries(invoices.map(i => [i.competencia, i.status]));
    expect(status).toEqual({ '2026-10': 'fechada', '2026-09': 'parcial', '2026-08': 'sem-pagamento' });
  });

  it('parcela futura vira fatura futura e não abre a tela', () => {
    const invoices = buildCardStatement({ ...base, transactions: [
      tx('p1', { date: '2026-12-05', installmentIndex: 1, installmentCount: 2, installmentGroupId: 'g' }),
      tx('p2', { date: '2027-01-05', installmentIndex: 2, installmentCount: 2, installmentGroupId: 'g' }),
    ] });
    expect(invoices.map(i => [i.competencia, i.status])).toEqual([['2026-12', 'futura'], ['2026-11', 'aberta']]);
    expect(defaultInvoice(invoices)?.competencia).toBe('2026-11');
  });

  it('estorno só abate quando a descrição diz que é estorno; lixeira e outros cartões ficam de fora', () => {
    const invoices = buildCardStatement({ ...base, transactions: [
      tx('compra', { date: '2026-12-01', value_cents: 10_000 as Centavos }),
      tx('estorno', { date: '2026-12-02', type: 'entrada', description: 'ESTORNO LOJA', value_cents: 3_000 as Centavos }),
      tx('ambigua', { date: '2026-12-03', type: 'entrada', description: 'CREDITO', value_cents: 9_000 as Centavos }),
      tx('apagada', { date: '2026-12-04', deletedAt: '2026-12-05' } as Partial<Transaction>),
      tx('outro', { date: '2026-12-04', cardId: 'outro' }),
    ] });
    expect(invoices).toHaveLength(1);
    expect(invoices[0]!.purchases.map(p => p.id).sort()).toEqual(['compra', 'estorno']);
    expect(invoices[0]!.netCents).toBe(7_000);
  });

  it('bate com projectCardInvoices na fatura aberta e nas futuras', () => {
    const transactions = [
      tx('a', { date: '2026-12-01', value_cents: 12_345 as Centavos }),
      tx('b', { date: '2027-01-02', value_cents: 6_000 as Centavos }),
      tx('c', { date: '2027-02-03', value_cents: 7_000 as Centavos }),
      tx('pag', { paidInvoiceMonth: '2026-11', value_cents: 2_345 as Centavos }),
    ];
    const invoices = buildCardStatement({ ...base, transactions });
    const proj = projectCardInvoices({ cardId: 'card', closingDay: 29, dueDay: 10, limitCents: 1_000_000 as Centavos, transactions, referenceDateISO: '2026-12-19' });
    expect(invoices.find(i => i.competencia === proj.currentCompetencia)!.netCents).toBe(proj.currentInvoiceCents);
    for (const fut of proj.futureInvoices) {
      expect(invoices.find(i => i.competencia === fut.competencia)!.netCents).toBe(fut.netCents);
    }
  });

  it('sem nada no cartão não há faturas', () => {
    expect(buildCardStatement({ ...base, transactions: [] })).toEqual([]);
    expect(defaultInvoice([])).toBeUndefined();
  });
});
