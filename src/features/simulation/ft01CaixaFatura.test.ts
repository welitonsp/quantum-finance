// FT01 (parte 2) — lado da fatura dos mesmos lançamentos de
// supabase/tests/ensaio_ft01_caixa_fatura.sh (que prova o caixa via cash_position,
// a fonte de Contas e Hoje). Invariante: caixa − fatura fechada a pagar fica
// constante até o vencimento, ou seja, cada pagamento sai do caixa e abate a
// fatura no mesmo dia, uma única vez. Dados fictícios.
import { describe, expect, it } from 'vitest';

import { cardsWithUnconfirmedInvoicePayments, hasUnconfirmedCurrentInvoiceTotal, projectCardInvoices } from '../../lib/cardProjection';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

const c = (n: number) => n as Centavos;
const CARD = 'card-ft01b';
const tx = (id: string, over: Partial<Transaction>): Transaction =>
  ({ id, description: id, value_cents: c(0), type: 'saida', category: 'Outros', cardId: CARD, ...over }) as Transaction;

const transactions: Transaction[] = [
  tx('compra', { value_cents: c(20_000), date: '2026-12-15' }),
  tx('parcial', { value_cents: c(5_000), date: '2027-01-03', paidInvoiceMonth: '2026-11', accountId: 'acc' } as Partial<Transaction>),
  tx('agendado', { value_cents: c(3_000), date: '2027-01-08', paidInvoiceMonth: '2026-11', accountId: 'acc' } as Partial<Transaction>),
  tx('estornado', { value_cents: c(7_000), date: '2027-01-02', paidInvoiceMonth: '2026-11', accountId: 'acc', isDeleted: true } as Partial<Transaction>),
];

/** Saldos medidos no ensaio SQL (cash_position da conta). */
const CASH_BY_DATE: Record<string, number> = {
  '2027-01-02': 100_000, '2027-01-03': 95_000, '2027-01-05': 95_000, '2027-01-07': 95_000, '2027-01-08': 92_000,
};

const invoiceOn = (date: string) => projectCardInvoices({
  cardId: CARD, closingDay: 30, dueDay: 10, limitCents: c(1_000_000), transactions,
  referenceDateISO: date, paymentCutoff: 'reference-date',
});

describe('FT01 — caixa (Contas/Hoje) e fatura (Cartões/Gêmeo) na mesma data', () => {
  it('a compra de 15/12 está na fatura de competência 2026-11, que vence em 10/01', () => {
    const p = invoiceOn('2027-01-02');
    expect(p.closedCompetencia).toBe('2026-11');
    expect(p.closedDueDateISO).toBe('2027-01-10');
  });

  it.each(Object.entries(CASH_BY_DATE))('em %s: caixa − fatura fechada = 80.000 (nenhum valor contado duas vezes)', (date, cash) => {
    expect(cash - invoiceOn(date).closedInvoiceCents).toBe(80_000);
  });

  it('pagamento agendado não abate antes do dia e marca a fatura como não confirmada', () => {
    expect(invoiceOn('2027-01-07').closedInvoiceCents).toBe(15_000);
    expect(invoiceOn('2027-01-07').hasUnverifiedPaymentDates).toBe(true);
    expect(cardsWithUnconfirmedInvoicePayments(transactions, '2027-01-07').has(CARD)).toBe(true);
    expect(invoiceOn('2027-01-08').closedInvoiceCents).toBe(12_000);
    expect(invoiceOn('2027-01-08').hasUnverifiedPaymentDates).toBe(false);
  });

  it('tela Cartões (sem corte) já abate o agendado; a Hoje detecta e não usa esse valor na previsão', () => {
    const cartoes = projectCardInvoices({
      cardId: CARD, closingDay: 30, dueDay: 10, limitCents: c(1_000_000), transactions, referenceDateISO: '2027-01-07',
    });
    expect(cartoes.closedInvoiceCents).toBe(12_000); // caixa ainda 95.000: o agendado sai só em 08/01
    const card = {
      id: CARD, closingDay: 30, dueDay: 10,
      metrics: { limitCents: c(1_000_000), faturaCents: cartoes.currentInvoiceCents, closedInvoiceCents: cartoes.closedInvoiceCents },
    };
    expect(hasUnconfirmedCurrentInvoiceTotal([card] as never, transactions, '2027-01-07')).toBe(true);
    expect(hasUnconfirmedCurrentInvoiceTotal([card] as never, transactions, '2027-01-08')).toBe(false);
  });

  it('pagamento estornado (excluído) não abate a fatura, assim como não sai do caixa', () => {
    expect(invoiceOn('2027-01-02').closedInvoiceCents).toBe(20_000);
  });

  it('comportamento atual: depois do vencimento a fatura fechada vale zero (presumida paga fora do app)', () => {
    expect(invoiceOn('2027-01-11').closedInvoiceCents).toBe(0);
  });
});
