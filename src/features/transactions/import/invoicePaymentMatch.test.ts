import { describe, it, expect } from 'vitest';
import {
  detectInvoicePayments, looksLikeInvoicePayment, listImportInvoiceTargets, applyConfirmedInvoiceTarget,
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
                     'INT PAG FAT CARTAO', 'Pag Fatura Cartão Crédito',
                     'ITAU BLACK 3110 4286', 'INT MC BLACK', 'ITAU VISA 0512 1163']) {
      expect(looksLikeInvoicePayment(d)).toBe(true);
    }
  });
  it('ignora compras, estorno e cashback', () => {
    for (const d of ['SUPERMERCADO PAGUE MENOS', 'Uber *Trip', 'ESTORNO FATURA', 'Cashback cartão',
                     'PIX ENVIADO MARIA', 'LOJA BLACK FRIDAY', 'PIX ITAU 0512', 'ITAU SEGUROS']) {
      expect(looksLikeInvoicePayment(d)).toBe(false);
    }
  });
});

describe('confirmação da fatura do extrato', () => {
  const december = compra(itau.id, '2026-12-10', 5000);
  const november = compra(itau.id, '2026-11-15', 20000);
  const october = compra(itau.id, '2026-10-15', 10000);
  const targets = listImportInvoiceTargets('2026-12-29', [itau], [december, november, october]);
  const payment: ReturnType<typeof linha> & Pick<Transaction, 'cardId' | 'paidInvoiceMonth'> =
    linha('pag', 'PAGTO FATURA', '2026-12-29', 10000);

  it('não cria vínculo sem escolher e preserva a competência de um ciclo antigo', () => {
    expect(applyConfirmedInvoiceTarget(payment, '', targets)).toBe(payment);
    const selected = targets.find(target => target.competencia === '2026-10')!;
    expect(selected.closingDateISO).toBe('2026-11-05');
    expect(applyConfirmedInvoiceTarget(payment, selected.key, targets)).toMatchObject({
      cardId: itau.id,
      paidInvoiceMonth: '2026-10',
      value_cents: 10000,
    });
  });

  it('rejeita opção que não é mais elegível, sem cair na fatura mais recente', () => {
    expect(() => applyConfirmedInvoiceTarget(payment, targets[0]!.key, [])).toThrow('selecionada mudou');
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
