import { describe, expect, it } from 'vitest';
import { parseNfcePdfLayout, type FiscalPdfCell } from './nfcePdfLayout';

const KEY = '52260711222333000181650010000001231123456780';
const cell = (text: string, x: number, y: number): FiscalPdfCell => ({ text, x, y, width: text.length * 4 });

function pages({
  first = ['1', 'Farinha fictícia 1 kg', '2,0000', 'UN', '15,00'],
  second = ['2', 'Tomate fictício', '0,7500', 'KG', '6,00'],
  products = '21,00',
  note = '20,90',
} = {}) {
  return [
    [
      cell('Chave de Acesso: ' + KEY.match(/.{4}/g)!.join(' '), 30, 700),
      cell('Data de Emissão: 04/07/2026 20:30:00-03:00', 30, 680),
      cell('Dados do Emitente', 30, 660),
      cell('Nome / Razão Social', 30, 640),
      cell('Mercado Exemplo', 30, 620),
      cell('Dados do Destinatário', 30, 600),
      cell('INFORMAÇÃO que não deve ser lida como emitente', 30, 580),
    ],
    [
      cell('Dados dos Produtos', 30, 700),
      ...['Num.', 'Descrição', 'Qtd.', 'Unidade', 'Valor(R$)'].map((s, i) => cell(s, [30, 70, 300, 370, 455][i]!, 680)),
      ...[first, second].flatMap((r, n) => r.map((s, i) => cell(s, [30, 70, 300, 370, 455][i]!, 660 - n * 20))),
      cell('Totais', 30, 600),
      cell('Valor Total dos Produtos', 30, 580),
      cell('Valor Total da NFe', 200, 580),
      cell(products, 30, 560),
      cell(note, 200, 560),
    ],
    [cell('Informações Adicionais', 30, 700)],
  ];
}

describe('PDF fiscal com tabela reconhecida', () => {
  it('separa valor total da linha, preço unitário e total da nota', () => {
    const doc = parseNfcePdfLayout(pages());
    expect(doc).toMatchObject({
      chaveAcesso: KEY, emitenteNome: 'Mercado Exemplo', emitidoEm: '2026-07-04',
      totalNotaCents: 2090, somaItensCents: 2100,
      itens: [{ totalCents: 1500, valorUnitarioStr: '7.50' }, { totalCents: 600, valorUnitarioStr: '8.00' }],
    });
  });

  it('só interpreta a coluna Valor como unitário se ela reconciliar com o total', () => {
    const doc = parseNfcePdfLayout(pages({
      first: ['1', 'Farinha teste', '2', 'UN', '7,50'],
      second: ['2', 'Tomate teste', '0,7500', 'KG', '8,00'],
    }));
    expect(doc.itens.map(i => i.totalCents)).toEqual([1500, 600]);
  });

  it('exige revisão quando a divisão gera frações de centavo', () => {
    const doc = parseNfcePdfLayout(pages({
      first: ['1', 'Farinha teste', '3', 'UN', '10,00'],
      products: '16,00',
    }));
    expect(doc.itens[0]).toMatchObject({ totalCents: 1000, valorUnitarioStr: '' });
  });

  it('recusa dois documentos e tabela cortada', () => {
    const valid = pages();
    expect(() => parseNfcePdfLayout([...valid, ...valid])).toThrow(/única tabela/);
    expect(() => parseNfcePdfLayout(valid.map(pg => pg.filter(e => e.text !== 'Totais')))).toThrow(/tabela completa/);
  });

  it('não aceita linha ausente, unidade desconhecida, nem valor divergente', () => {
    expect(() => parseNfcePdfLayout(pages({ second: ['3', 'Tomate teste', '1', 'KG', '6,00'] }))).toThrow(/fora de ordem/);
    expect(() => parseNfcePdfLayout(pages({ second: ['2', 'Tomate teste', '1', 'DESCONHEC', '6,00'] }))).toThrow(/inválido/);
    expect(() => parseNfcePdfLayout(pages({ products: '22,00' }))).toThrow(/conciliar/);
  });

  it('recusa se as duas interpretações fecham o total mas alteram itens', () => {
    expect(() => parseNfcePdfLayout(pages({
      first: ['1', 'Farinha teste', '2', 'UN', '5,00'],
      second: ['2', 'Tomate teste', '0,50', 'KG', '10,00'],
      products: '15,00',
    }))).toThrow(/conciliar/);
  });

  it('não aceita documentos sem chave ou com dígito alterado', () => {
    const doc = pages().map(pg => pg.filter(e => !e.text.startsWith('Chave')));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/chave de acesso/);
    doc[0]!.push(cell('Chave de Acesso: ' + KEY.slice(0,-1) + '1', 30, 700));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/não é válida/);
  });
});
