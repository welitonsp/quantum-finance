import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { categoryForSms, readCardSms, reviewSms, sameStore, smsMissingFromInvoice } from './cardSms';

// Lojas, finais, nomes e valores fictícios, no formato real do aviso.
const TODAY = '2026-12-24';
const A = 'Compra aprovada no seu CARTAO FICTICIO final 1234 - MERCADO DO SOL valor RS 6,24 em 23/12, as 07h31.';
const B = 'Compra aprovada no CARTAO FICTICIO p/ PESSOA DE TESTE - FEIRA - LUA & CIA valor R$ 1.099,95 em 24/12/2026 as 14h30.';
const card = { id: 'c1', closingDay: 29 };

const tx = (data: Partial<Transaction>): Transaction => ({
  id: Math.random().toString(36), description: 'MERCADO DO SOL', value_cents: 624, schemaVersion: 2, type: 'saida',
  category: 'Alimentação', date: '2026-12-23', source: 'pdf', cardId: 'c1', ...data,
} as Transaction);
const statusOf = (text: string, history: Transaction[]) =>
  reviewSms(readCardSms(text, TODAY).purchases, history, card).map(item => item.status);

describe('readCardSms', () => {
  it('lê os dois formatos, colados juntos e com quebra de linha', () => {
    const { purchases, unread } = readCardSms(`${A}\n\n${B.replace(' valor', '\nvalor')}${A}`, TODAY);
    expect(unread).toEqual([]);
    expect(purchases).toEqual([
      { fitId: 'sms:2026-12-23T07:31:1234:mercadodosol', store: 'MERCADO DO SOL', cents: 624, date: '2026-12-23', time: '07:31', cardFinal: '1234' },
      { fitId: 'sms:2026-12-24T14:30:adicional:feiraluacia', store: 'FEIRA - LUA & CIA', cents: 109_995, date: '2026-12-24', time: '14:30', cardFinal: null },
    ]);
  });

  it('separa duas compras iguais pela hora', () => {
    expect(readCardSms(A + A.replace('07h31', '19h02'), TODAY).purchases).toHaveLength(2);
  });

  it('sem ano, usa a data mais recente que já passou', () => {
    const read = (dayMonth: string, today: string) => readCardSms(A.replace('23/12', dayMonth), today).purchases[0]?.date;
    expect(read('30/12', '2027-01-02')).toBe('2026-12-30');
    expect(read('02/01', '2027-01-02')).toBe('2027-01-02');
    expect(read('29/02', '2027-03-01')).toBeUndefined();
  });

  it.each([
    ['parcelada depois do valor', A.replace(' em 23/12', ' em 3x em 23/12')],
    ['parcelada no fim', A.replace('07h31.', '07h31, em 3x sem juros.')],
    ['parcelada por extenso', A.replace('07h31.', '07h31. Parcelado')],
    ['outra moeda', A.replace('RS', 'USD')],
    ['data no futuro', B.replace('24/12/2026', '25/12/2026')],
    ['valor zero', A.replace('6,24', '0,00')],
    ['centavos incompletos', A.replace('6,24', '6,2')],
    ['cancelada', A.replace('aprovada', 'cancelada')],
    ['não aprovada', A.replace('aprovada', 'não aprovada')],
  ])('não adivinha: %s', (_name, text) => {
    const { purchases, unread } = readCardSms(text, TODAY);
    expect(purchases).toEqual([]);
    expect(unread).toHaveLength(1);
  });

  it('um aviso de compra parcelada não derruba o de compra à vista', () => {
    const { purchases, unread } = readCardSms(`${A} Compra parcelada aprovada na LOJA em 3x.`, TODAY);
    expect(purchases).toHaveLength(1);
    expect(unread).toEqual(['Compra parcelada aprovada na LOJA em 3x.']);
  });

  it('mostra o que sobrou sem perder a compra', () => {
    const { purchases, unread } = readCardSms(`${A} Estorno de R$ 5,00 na LOJA.`, TODAY);
    expect(purchases).toHaveLength(1);
    expect(unread).toEqual(['Estorno de R$ 5,00 na LOJA.']);
  });
});

describe('reviewSms', () => {
  it('é nova sem nada parecido no cartão', () => {
    expect(statusOf(A, [
      tx({ value_cents: 625 as Centavos, date: '2026-11-10' }), tx({ cardId: 'c2' }), tx({ type: 'entrada' }),
      tx({ description: 'MERCADO DO SOL 02/03', date: '2026-11-10' }), tx({ paidInvoiceMonth: '2026-11' }),
    ])).toEqual(['new']);
  });

  it('reconhece a mesma compra no app, na fatura e feita à mão', () => {
    const { purchases } = readCardSms(A, TODAY);
    expect(statusOf(A, [tx({ source: 'manual', fitId: purchases[0]!.fitId, description: 'Nome trocado' })])).toEqual(['saved']);
    expect(statusOf(A, [tx({ date: '2026-12-28' })])).toEqual(['invoice']);
    expect(statusOf(A, [tx({ source: 'manual', description: 'Padaria', date: '2026-12-22' })])).toEqual(['manual']);
    expect(statusOf(A, [tx({ source: 'manual', fitId: purchases[0]!.fitId, isDeleted: true })])).toEqual(['deleted']);
  });

  it('uma linha explica só uma compra, e a de mesma loja vem primeiro', () => {
    const other = A.replace('MERCADO DO SOL', 'POSTO DA LUA');
    expect(statusOf(other + A, [tx({ source: 'manual' })])).toEqual(['new', 'manual']);
    expect(statusOf(A + A.replace('07h31', '08h00'), [tx({ source: 'manual' })])).toEqual(['manual', 'new']);
  });

  it('avisa quando a fatura do período já entrou sem a compra', () => {
    expect(statusOf(A, [tx({ description: 'OUTRA LOJA', value_cents: 900 as Centavos, date: '2026-12-01' })])).toEqual(['closed']);
    expect(statusOf(A, [tx({ description: 'OUTRA LOJA', value_cents: 900 as Centavos, date: '2026-11-20' })])).toEqual(['new']);
  });
});

describe('fatura e categoria', () => {
  const sms = tx({ source: 'manual', fitId: 'sms:x' });
  it('aponta a compra do SMS que a fatura importada não trouxe', () => {
    expect(smsMissingFromInvoice([sms], [card])).toEqual([]);
    expect(smsMissingFromInvoice([sms, tx({ date: '2026-12-02' })], [card])).toEqual([sms]);
    expect(smsMissingFromInvoice([{ ...sms, isDeleted: true }, tx({})], [card])).toEqual([]);
  });

  it('casa o nome cortado pelo banco', () => {
    expect(sameStore('SACOLAO FICTICIO', 'Sacolão Ficticio')).toBe(false);
    expect(sameStore('MERCADO DO SOL', 'mercado do sol matriz')).toBe(true);
    expect(sameStore('LOJA', 'LOJA DO SOL')).toBe(false);
  });

  it('segue a regra da pessoa, depois a última escolha na loja, depois o dicionário', () => {
    const history = [tx({ category: 'Lazer', date: '2026-10-01' }), tx({ category: 'Casa', date: '2026-11-01' }), tx({ category: 'Diversos', date: '2026-12-01' })];
    expect(categoryForSms('MERCADO DO SOL', history, [{ keywords: ['mercado do sol'], category: 'Saúde' }])).toBe('Saúde');
    expect(categoryForSms('MERCADO DO SOL', history, [])).toBe('Casa');
    expect(categoryForSms('ZZQ WWK', [], [])).toBe('Diversos');
  });
});
