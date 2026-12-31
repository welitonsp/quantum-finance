// Posições no formato do PDF do Itaú; nomes, lojas e valores inventados.
import { describe, expect, it } from 'vitest';
import { itauInvoiceToParsedRows, parseItauCardInvoice, type PdfTextItem } from './itauCardInvoice';
import { markPurchaseDates, paintedImages, type PdfImage } from './itauPurchaseMarks';

const OPS = {
  save: 1, restore: 2, transform: 3, paintFormXObjectBegin: 4, paintFormXObjectEnd: 5, paintImageMaskXObject: 6, paintImageXObject: 7,
};
const row = (x: number, y: number, date: string, store: string, value: string): PdfTextItem[] =>
  [{ str: date, x, y }, { str: store, x: x + 27, y }, { str: value, x: x + 170, y }];
const icon = (x: number, y: number, pixelWidth: number, pixelHeight: number): PdfImage =>
  ({ x: x - 9, y: y - 1, width: 8.5, height: 8, pixelWidth, pixelHeight });

const items: PdfTextItem[] = [
  { str: 'Vencimento: 05/12/2026', x: 200, y: 700 },
  { str: 'Lançamentos: compras e saques', x: 151, y: 680 },
  { str: 'Lançamentos: compras e saques', x: 367, y: 680 },
  { str: 'BELTRANA DE TAL (final 2222)', x: 151, y: 662 },
  ...row(151, 644, '03/11', 'FARMACIA MODELO', '10,00'),
  ...row(151, 626, '04/11', 'LOJA SEM SIMBOLO', '20,00'),
  ...row(151, 608, '05/11', 'PRACA DE PEDAGIO', '30,00'),
  { str: 'FULANO DE TAL (final 1111)', x: 367, y: 662 },
  ...row(367, 644, '06/11', 'LOJA ONLINE 01/03', '40,00'),
  ...row(367, 626, '07/11', 'SIMBOLO NOVO', '50,00'),
  { str: 'Lançamentos: produtos e serviços', x: 367, y: 590 },
  ...row(367, 572, '08/11', 'PIX PARCELADO TESTE', '5,00'),
  { str: 'Total dos lançamentos atuais 155,00', x: 367, y: 554 },
];
const images = [
  icon(151, 644, 90, 85), icon(151, 608, 34, 34), icon(367, 644, 36, 36),
  icon(367, 626, 50, 50), // símbolo que o app não conhece
  { x: 40, y: 100, width: 8.5, height: 8, pixelWidth: 90, pixelHeight: 85 }, // legenda
];

describe('símbolos da fatura do Itaú', () => {
  const invoice = parseItauCardInvoice([{ items: markPurchaseDates(items, images) }]);

  it('diz quem comprou, o final e como foi pago', () => {
    expect(invoice.rows.map(r => [r.description, r.cardHolder, r.cardFinal, r.cardChannel])).toEqual([
      ['FARMACIA MODELO', 'BELTRANA DE TAL', '2222', 'carteira_digital'],
      ['LOJA SEM SIMBOLO', 'BELTRANA DE TAL', '2222', null],
      ['PRACA DE PEDAGIO', 'BELTRANA DE TAL', '2222', 'cartao_senha'],
      ['LOJA ONLINE 01/03', 'FULANO DE TAL', '1111', 'virtual'],
      ['SIMBOLO NOVO', 'FULANO DE TAL', '1111', null],
      ['PIX PARCELADO TESTE', null, null, null],
    ]);
  });

  it('não muda datas, valores nem a soma da fatura', () => {
    const plain = parseItauCardInvoice([{ items }]);
    expect(invoice.meta).toEqual(plain.meta);
    expect(invoice.meta.matchesTotal).toBe(true);
    expect(invoice.rows.map(r => [r.date, r.cents])).toEqual(plain.rows.map(r => [r.date, r.cents]));
  });

  it('leva os dados para a importação só quando existem', () => {
    const [first, second] = itauInvoiceToParsedRows(invoice);
    expect(first).toMatchObject({ cardHolder: 'BELTRANA DE TAL', cardFinal: '2222', cardChannel: 'carteira_digital' });
    expect(second).not.toHaveProperty('cardChannel');
  });

  it('acha a posição das imagens dentro de transformações e formulários', () => {
    const operators = {
      fnArray: [1, 3, 6, 2, 4, 3, 7, 5, 6],
      argsArray: [
        null, [8, 0, 0, 8, 142, 643], [{ width: 90, height: 85 }], null,
        [[2, 0, 0, 2, 10, 20], null], [4, 0, 0, 4, 5, 5], ['img', 36, 36], null, [{ width: 34, height: 34 }],
      ],
    };
    expect(paintedImages(operators, OPS)).toEqual([
      { x: 142, y: 643, width: 8, height: 8, pixelWidth: 90, pixelHeight: 85 },
      { x: 20, y: 30, width: 8, height: 8, pixelWidth: 36, pixelHeight: 36 },
      { x: 0, y: 0, width: 1, height: 1, pixelWidth: 34, pixelHeight: 34 },
    ]);
  });
});
