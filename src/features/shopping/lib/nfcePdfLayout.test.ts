import { describe, expect, it } from 'vitest';
import { parseNfcePdfLayout, type FiscalPdfCell } from './nfcePdfLayout';

const KEY = '52260711222333000181650010000001231123456780';
const cell = (text: string, x: number, y: number): FiscalPdfCell => ({ text, x, y, width: text.length * 4 });

function pages({
  first = ['1', 'Farinha fictícia 1 kg', '2,0000', 'UN', '15,00'],
  second = ['2', 'Tomate fictício', '0,7500', 'KG', '6,00'],
  products = '21,00',
  note = '20,90',
  extraTotals = [] as FiscalPdfCell[],
  extraInfo = [] as FiscalPdfCell[],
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
      ...extraTotals,
    ],
    [cell('Informações Adicionais', 30, 700), ...extraInfo],
  ];
}

describe('PDF fiscal com tabela reconhecida', () => {
  it('lê uma chave completa na linha seguinte abaixo do rótulo, na mesma página', () => {
    const doc = pages();
    doc[0]!.splice(0,1, cell('Chave de Acesso:',30,710), cell(KEY.match(/.{4}/g)!.join(' '),30,690));
    expect(parseNfcePdfLayout(doc)).toMatchObject({ chaveAcesso: KEY, somaItensCents: 2100 });
  });
  it('não procura 44 dígitos soltos fora do lugar da chave', () => {
    const doc = pages();
    doc[0]!.splice(0,1, cell('Chave de Acesso:',30,720), cell(KEY,110,700));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/chave de acesso/i);
    doc[0]!.splice(1,1, cell(KEY,30,674));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/chave de acesso/i);
    doc[0]!.splice(0,2, cell(KEY,30,700));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/chave de acesso/i);
  });

  it('não liga o rótulo da chave a uma linha na página seguinte', () => {
    const doc = pages();
    doc[0]!.splice(0,1, cell(KEY,30,690));
    expect(() => parseNfcePdfLayout([[cell('Chave de Acesso:',30,710)], ...doc])).toThrow(/chave de acesso/i);
  });

  it('confere o DV na linha seguinte e recusa chaves conflitantes', () => {
    const doc = pages();
    doc[0]!.splice(0,1, cell('Chave de Acesso:',30,710), cell(KEY.slice(0,-1)+'1',30,690));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/não é válida/i);
    doc[0]!.splice(1,1, cell(KEY,30,690));
    doc[2]!.push(cell('Chave de Acesso: 52260711222333000181650010000001241123456787',30,670));
    expect(() => parseNfcePdfLayout(doc)).toThrow(/chave de acesso/i);
  });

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

describe('tributos informados no PDF', () => {
  it('sem rótulo de tributos, a nota segue sem impostos', () => {
    expect(parseNfcePdfLayout(pages()).tributos).toEqual({ aproximadoCents: null, ibsCents: null, cbsCents: null });
  });

  it('lê o valor aproximado dos tributos abaixo do rótulo nos totais', () => {
    const doc = parseNfcePdfLayout(pages({ extraTotals: [
      cell('Valor Aproximado dos Tributos', 30, 540), cell('3,21', 30, 520),
    ] }));
    expect(doc.tributos).toEqual({ aproximadoCents: 321, ibsCents: null, cbsCents: null });
    expect(doc.totalNotaCents).toBe(2090);
  });

  it('lê a linha da Lei 12.741/2012 com valor e percentual na mesma célula', () => {
    const doc = parseNfcePdfLayout(pages({ extraInfo: [
      cell('Tributos Totais Incidentes (Lei Federal 12.741/2012): R$ 4,05 (19,38%)', 30, 680),
    ] }));
    expect(doc.tributos.aproximadoCents).toBe(405);
  });

  it('lê IBS e CBS quando o PDF já mostra', () => {
    const doc = parseNfcePdfLayout(pages({ extraTotals: [
      cell('Valor IBS', 30, 540), cell('Valor CBS', 200, 540), cell('0,10', 30, 520), cell('0,90', 200, 520),
    ] }));
    expect(doc.tributos).toEqual({ aproximadoCents: null, ibsCents: 10, cbsCents: 90 });
  });

  it('frase livre ou valores em conflito não viram imposto', () => {
    expect(parseNfcePdfLayout(pages({ extraInfo: [
      cell('Tributos Totais Incidentes (Lei Federal 12.741/2012): Federal R$ 1,00 Estadual R$ 2,21', 30, 680),
      cell('9,99', 30, 660),
    ] })).tributos.aproximadoCents).toBeNull();
    expect(parseNfcePdfLayout(pages({
      extraTotals: [cell('Valor Aproximado dos Tributos', 30, 540), cell('3,21', 30, 520)],
      extraInfo: [cell('Tributos Totais Incidentes (Lei Federal 12.741/2012): R$ 4,05', 30, 680)],
    })).tributos.aproximadoCents).toBeNull();
  });

  it('um rótulo que só começa com IBS não é lido como imposto', () => {
    const doc = parseNfcePdfLayout(pages({ extraTotals: [cell('IBSCBS base', 30, 540), cell('7,00', 30, 520)] }));
    expect(doc.tributos.ibsCents).toBeNull();
  });
});
