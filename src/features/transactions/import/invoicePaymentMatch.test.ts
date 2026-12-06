import { describe, it, expect } from 'vitest';
import {
  detectInvoicePayments, looksLikeInvoicePayment, paidInvoiceMonthForPayment,
} from './invoicePaymentMatch';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';

const itau = { id: 'c-itau', name: 'Itaú Platinum', closingDay: 5, dueDay: 12, limit: 500000, active: true };
const nubank = { id: 'c-nu', name: 'Nubank', closingDay: 25, dueDay: 2, limit: 300000, active: true };

function compra(cardId: string, date: string, cents: number): Transaction {
  return {
    id: `t-${cardId}-${date}-${cents}`, description: 'Compra', value_cents: cents as Centavos,
    type: 'saida', category: 'Lazer', date, cardId, schemaVersion: 2,
  } as unknown as Transaction;
}

function linha(id: string, description: string, date: string, cents: number, type: 'saida' | 'entrada' = 'saida') {
  return { id, description, date, value_cents: cents as Centavos, type };
}

describe('looksLikeInvoicePayment', () => {
  it('reconhece as descrições comuns dos bancos', () => {
    for (const d of ['PAGTO FATURA ITAU CARD', 'Pagamento de fatura', 'PGTO CARTAO NUBANK',
                     'INT PAG FAT CARTAO', 'Pag Fatura Cartão Crédito']) {
      expect(looksLikeInvoicePayment(d)).toBe(true);
    }
  });
  it('ignora compras, estorno e cashback', () => {
    for (const d of ['SUPERMERCADO PAGUE MENOS', 'Uber *Trip', 'ESTORNO FATURA', 'Cashback cartão',
                     'PIX ENVIADO MARIA']) {
      expect(looksLikeInvoicePayment(d)).toBe(false);
    }
  });
});

describe('paidInvoiceMonthForPayment', () => {
  it('pagamento no vencimento quita a fatura que fechou antes (rótulo pelo início da janela)', () => {
    // fechamento 5: pagamento em 12/03 quita a fatura de 05/02–04/03 → 2026-02
    expect(paidInvoiceMonthForPayment('2026-03-12', 5)).toBe('2026-02');
    // fechamento 25, vencimento 2: pagamento em 02/04 quita 25/02–24/03 → 2026-02
    expect(paidInvoiceMonthForPayment('2026-04-02', 25)).toBe('2026-02');
  });
});

describe('detectInvoicePayments', () => {
  const existentes = [
    compra('c-itau', '2026-02-10', 120000),
    compra('c-itau', '2026-02-20', 30000),
    compra('c-nu', '2026-03-01', 80000),
  ];

  it('sem cartão cadastrado não sugere nada', () => {
    expect(detectInvoicePayments([linha('1', 'PAGTO FATURA', '2026-03-12', 150000)], [], existentes)).toEqual([]);
  });

  it('com um cartão só, sugere ele', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-12', 99)], [itau], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-itau' }]);
  });

  it('com dois cartões, escolhe pelo valor da fatura fechada', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-12', 150000)], [nubank, itau], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-itau' }]);
  });

  it('com dois cartões, escolhe pelo nome na descrição', () => {
    const r = detectInvoicePayments([linha('1', 'PGTO CARTAO NUBANK', '2026-03-30', 1)], [itau, nubank], existentes);
    expect(r).toEqual([{ txId: '1', cardId: 'c-nu' }]);
  });

  it('com dois cartões e nada indicando, deixa a escolha para a pessoa', () => {
    const r = detectInvoicePayments([linha('1', 'PAGAMENTO FATURA', '2026-03-30', 1)], [itau, nubank], existentes);
    expect(r).toEqual([{ txId: '1', cardId: null }]);
  });

  it('ignora entradas e lançamentos que não são fatura', () => {
    const r = detectInvoicePayments([
      linha('1', 'ESTORNO FATURA', '2026-03-12', 100, 'entrada'),
      linha('2', 'Mercado', '2026-03-12', 100),
    ], [itau], existentes);
    expect(r).toEqual([]);
  });
});
