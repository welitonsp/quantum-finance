// Amostras sintéticas no formato da fatura do Itaú: nomes, lojas, cartões e
// valores inventados; só a disposição (colunas, blocos, posições) imita o PDF.
import { describe, expect, it } from 'vitest';
import {
  cardInvoiceSummary, isItauCardInvoice, itauInvoiceToParsedRows, itauPageLines, mapItauCategory,
  parseItauCardInvoice, type PdfTextItem, type PdfTextPage,
} from './itauCardInvoice';

const LEFT = 151;   // margem da coluna da esquerda
const RIGHT = 367;  // início da coluna da direita
const ROW = 18;

/** Monta uma coluna: cada entrada é uma linha; compras ganham a linha da categoria logo abaixo. */
function column(x0: number, startY: number, lines: Array<string | [string, string, string, string?]>): PdfTextItem[] {
  const items: PdfTextItem[] = [];
  let y = startY;
  for (const line of lines) {
    if (typeof line === 'string') {
      items.push({ str: line, x: x0, y });
    } else {
      const [date, desc, value, category] = line;
      items.push({ str: date, x: x0, y }, { str: desc, x: x0 + 27, y }, { str: value, x: x0 + 170, y });
      if (category) items.push({ str: category, x: x0 + 27, y: y - 9 });
    }
    y -= ROW;
  }
  return items;
}

const page1: PdfTextPage = {
  items: [
    { str: 'Resumo da fatura em R$', x: 360, y: 760 },
    { str: 'Total da fatura anterior', x: 360, y: 745 }, { str: '1.000,00', x: 540, y: 745 },
    { str: 'Pagamento efetuado em 30/11/2026', x: 360, y: 730 }, { str: '- 1.000,00', x: 540, y: 730 },
    { str: 'Postagem: 28/12/2026', x: 200, y: 715 },
    { str: 'Lançamentos atuais', x: 370, y: 715 }, { str: '654,14', x: 540, y: 715 },
    { str: 'Vencimento: 05/01/2027', x: 200, y: 700 },
    { str: 'Total desta fatura', x: 370, y: 700 }, { str: '654,14', x: 540, y: 700 },
    { str: 'Previsão prox. Fechamento: 28/01/2027', x: 200, y: 685 },
  ],
};

const page2: PdfTextPage = {
  items: [
    { str: 'Lançamentos: compras e saques', x: LEFT, y: 680 },
    { str: 'Lançamentos: compras e saques', x: RIGHT, y: 680 },
    ...column(LEFT, 662, [
      'FULANO DE TAL (final 1111)',
      'DATA ESTABELECIMENTO VALOR EM R$',
      ['10/12', 'MERCADO EXEMPLO', '100,00', 'ALIMENTAÇÃO .CIDADE A'],
      ['15/12', 'FARMACIA MODELO', '50,00', 'SAÚDE .CIDADE A'],
      ['20/12', 'LOJA FICTICIA', '- 20,00', 'VESTUÁRIO .CIDADE A'],
      ['02/01', 'POSTO TESTE', '80,00', 'VEÍCULOS .CIDADE B'],
      ['12/03', 'CURSO ONLINE      03/10', '120,00', 'EDUCAÇÃO .CIDADE C'],
      ['05/12', 'MARKETPLACE*ABC02/05', '60,00', 'DIVERSOS .CIDADE D'],
      'Lançamentos no cartão (final 1111) 390,00',
    ]),
    ...column(RIGHT, 662, [
      'BELTRANA DE TAL (final 2222)',
      'DATA ESTABELECIMENTO VALOR EM R$',
      ['26/12', 'PADARIA SEM CATEGORIA', '15,00', 'CIDADE A'],
      ['27/12', 'CINEMA DEMO', '42,50', 'TURISMO E ENTRETENIM.CIDADE B'],
      'Lançamentos no cartão (final 2222) 57,50',
    ]),
    { str: 'Continua...', x: 500, y: 90 },
  ],
};

// Página com a coluna da direita mais à esquerda (o PDF real muda a margem).
const page3: PdfTextPage = {
  items: [
    { str: 'Lançamentos: compras e saques', x: 40, y: 700 },
    { str: 'Lançamentos: compras e saques', x: 300, y: 700 },
    ...column(40, 682, [
      'FULANO DE TAL (final 3333)',
      ['21/12', 'ASSINATURA DIGITAL', '9,90', 'TURISMO E ENTRETENIM.CIDADE E'],
      ['22/12', 'HORTIFRUTI EXEMPLO', '37,16', 'ALIMENTAÇÃO .CIDADE A'],
      'Lançamentos no cartão (final 3333) 47,06',
    ]),
    // O "L" do resumo fica encostado na coluna da esquerda, na altura da última compra.
    { str: 'L', x: 296, y: 664 },
    ...column(300, 682, [
      'Lançamentos: produtos e serviços',
      'DATA PRODUTOS/SERVIÇOS VALOR EM R$',
      ['13/11', 'PIX PARCELADO TESTE02/02', '153,13'],
      'Principal (R$ 143,80 ) + Juros (R$ 9,33 )',
      'Lançamentos produtos e serviços 153,13',
      'Lançamentos internacionais',
      'FULANO DE TAL (final 1111)',
      ['23/12', 'LOJA EXTERIOR', '6,21'],
      'Cidade X 5,90 BRL 1,04',
      'Dólar de Conversão R$ 5,97',
      'Total transações inter. em R$ 6,21',
      'Repasse de IOF em R$ 0,24',
      'Total lançamentos inter. em R$ 6,45',
      'Total dos lançamentos atuais 654,14',
      'Compras parceladas - próximas faturas',
      'DATA ESTABELECIMENTO VALOR EM R$',
      ['12/03', 'CURSO ONLINE      04/10', '120,00'],
      ['05/12', 'MARKETPLACE*ABC03/05', '60,00'],
      'Próxima fatura 180,00',
      'Total para próximas faturas 1.020,00',
    ]),
  ],
};

const page4: PdfTextPage = {
  items: [
    { str: 'Limites de crédito', x: 40, y: 700 }, { str: 'Valor em R$', x: 200, y: 700 },
    { str: 'Limite total de crédito', x: 40, y: 685 }, { str: '50.000,00', x: 200, y: 685 },
    // Tabela de simulação com data e valor: não pode virar compra.
    { str: '05/02 Total a pagar 1.300,00', x: 320, y: 600 },
  ],
};

const PAGES = [page1, page2, page3, page4];

describe('parseItauCardInvoice', () => {
  const invoice = parseItauCardInvoice(PAGES);

  it('lê o cabeçalho da fatura', () => {
    expect(invoice.meta.dueDateISO).toBe('2027-01-05');
    expect(invoice.meta.totalCents).toBe(65414);
    expect(invoice.meta.currentChargesCents).toBe(65414);
    expect(invoice.meta.limitCents).toBe(5000000);
    expect(invoice.meta.nextClosingISO).toBe('2027-01-28');
  });

  it('a soma das linhas bate com o total dos lançamentos atuais', () => {
    expect(invoice.meta.sumCents).toBe(65414);
    expect(invoice.meta.matchesTotal).toBe(true);
  });

  it('lê as duas colunas, todos os cartões e deixa as parcelas futuras de fora', () => {
    expect(invoice.rows).toHaveLength(13);
    expect(invoice.meta.futureInstallmentsSkipped).toBe(2);
    // produtos e serviços não têm cartão; o IOF fica no cartão da compra internacional
    expect(invoice.rows.map(r => r.cardFinal)).toEqual([
      '1111', '1111', '1111', '1111', '1111', '1111', '2222', '2222', '3333', '3333', null, '1111', '1111',
    ]);
  });

  it('põe o ano certo: dezembro na fatura de janeiro fica no ano anterior', () => {
    const byDesc = Object.fromEntries(invoice.rows.map(r => [r.description, r.date]));
    expect(byDesc['MERCADO EXEMPLO']).toBe('2026-12-10');
    expect(byDesc['POSTO TESTE']).toBe('2027-01-02');
    expect(byDesc['CURSO ONLINE 03/10']).toBe('2026-03-12');
  });

  it('separa a parcela, mesmo grudada no nome', () => {
    const curso = invoice.rows.find(r => r.description.startsWith('CURSO'));
    const market = invoice.rows.find(r => r.description.startsWith('MARKETPLACE'));
    expect(curso).toMatchObject({ description: 'CURSO ONLINE 03/10', installment: '03/10' });
    expect(market).toMatchObject({ description: 'MARKETPLACE*ABC 02/05', installment: '02/05' });
  });

  it('valor negativo é crédito (estorno)', () => {
    expect(invoice.rows.find(r => r.description === 'LOJA FICTICIA')).toMatchObject({ kind: 'credito', cents: 2000 });
  });

  it('traduz a categoria do banco; DIVERSOS e linha só com cidade ficam sem categoria', () => {
    const cat = Object.fromEntries(invoice.rows.map(r => [r.description, r.bankCategory]));
    expect(cat['MERCADO EXEMPLO']).toBe('Alimentação');
    expect(cat['FARMACIA MODELO']).toBe('Saúde');
    expect(cat['POSTO TESTE']).toBe('Transporte');
    expect(cat['CINEMA DEMO']).toBe('Lazer');
    expect(cat['MARKETPLACE*ABC 02/05']).toBeNull();
    expect(cat['PADARIA SEM CATEGORIA']).toBeNull();
  });

  it('não perde a compra que fica na altura do "L" do resumo', () => {
    expect(invoice.rows.find(r => r.description === 'HORTIFRUTI EXEMPLO')?.cents).toBe(3716);
  });

  it('lê produtos e serviços e a compra internacional com o IOF', () => {
    expect(invoice.rows.find(r => r.kind === 'servico')).toMatchObject({ description: 'PIX PARCELADO TESTE 02/02', cents: 15313 });
    expect(invoice.rows.find(r => r.description === 'LOJA EXTERIOR')?.cents).toBe(621);
    expect(invoice.rows.find(r => r.kind === 'iof')).toMatchObject({ cents: 24, date: '2026-12-23', bankCategory: 'Tarifas Bancárias' });
  });

  it('acusa quando a soma não bate', () => {
    const broken = parseItauCardInvoice([page1, { items: page2.items.filter(i => i.str !== '50,00') }, page3, page4]);
    expect(broken.meta.matchesTotal).toBe(false);
    expect(cardInvoiceSummary(broken).matchesTotal).toBe(false);
  });
});

describe('itauPageLines', () => {
  it('lê a coluna da esquerda inteira antes da direita', () => {
    const lines = itauPageLines(page2);
    expect(lines.indexOf('Lançamentos no cartão (final 1111) 390,00'))
      .toBeLessThan(lines.indexOf('BELTRANA DE TAL (final 2222)'));
  });
});

describe('isItauCardInvoice', () => {
  it('reconhece a fatura e recusa outro PDF', () => {
    expect(isItauCardInvoice(PAGES)).toBe(true);
    expect(isItauCardInvoice([{ items: [{ str: 'Extrato conta corrente', x: 0, y: 0 }] }])).toBe(false);
    expect(() => parseItauCardInvoice([{ items: [] }])).toThrow(/Itaú/);
  });
});

describe('mapItauCategory', () => {
  it('ignora acento e caixa', () => {
    expect(mapItauCategory('alimentacao')).toBe('Alimentação');
    expect(mapItauCategory('VESTUÁRIO')).toBe('Vestuário');
    expect(mapItauCategory('MORADIA')).toBe('Moradia');
    expect(mapItauCategory('DIVERSOS')).toBeNull();
  });
});

describe('itauInvoiceToParsedRows', () => {
  const rows = itauInvoiceToParsedRows(parseItauCardInvoice(PAGES), 'pdf');

  it('crédito vira entrada marcada como ESTORNO; o resto é saída do cartão', () => {
    const credit = rows.find(r => r.description.includes('LOJA FICTICIA'));
    expect(credit).toMatchObject({ description: 'ESTORNO LOJA FICTICIA', type: 'entrada', value_cents: 2000 });
    expect(rows.filter(r => r.type === 'saida')).toHaveLength(12);
    expect(rows.every(r => r.account === 'cartao_credito' && r.category === 'Importado')).toBe(true);
  });

  it('leva a categoria do banco à parte, sem gravar no lançamento', () => {
    expect(rows.find(r => r.description === 'MERCADO EXEMPLO')?._bankCategory).toBe('Alimentação');
    expect(rows.find(r => r.description === 'PADARIA SEM CATEGORIA')?._bankCategory).toBeUndefined();
  });

  it('ids diferentes para linhas iguais', () => {
    expect(new Set(rows.map(r => r.id)).size).toBe(rows.length);
  });
});

describe('cardInvoiceSummary', () => {
  it('resume para a tela', () => {
    expect(cardInvoiceSummary(parseItauCardInvoice(PAGES))).toEqual({
      bank: 'itau', dueDateISO: '2027-01-05', totalCents: 65414, sumCents: 65414, matchesTotal: true,
      checkedAgainstCents: 65414, rowCount: 13, futureInstallmentsSkipped: 2,
    });
  });
});

describe('página com compras de um lado e outra seção do outro', () => {
  // Só um título "compras e saques"; a direita começa com produtos e serviços.
  const mixed: PdfTextPage = {
    items: [
      { str: 'Lançamentos: compras e saques', x: LEFT, y: 680 },
      ...column(LEFT, 662, [
        'FULANO DE TAL (final 1111)',
        ['10/12', 'MERCADO EXEMPLO', '100,00', 'ALIMENTAÇÃO .CIDADE A'],
        'Lançamentos no cartão (final 1111) 100,00',
      ]),
      ...column(RIGHT, 680, [
        'Lançamentos: produtos e serviços',
        ['11/12', 'ANUIDADE TESTE', '20,00'],
        'Lançamentos produtos e serviços 20,00',
        'Total dos lançamentos atuais 120,00',
      ]),
    ],
  };

  it('lê as duas colunas separadas, sem juntar linhas da mesma altura', () => {
    const inv = parseItauCardInvoice([page1, mixed]);
    expect(inv.rows.map(r => [r.date, r.description, r.cents, r.kind])).toEqual([
      ['2026-12-10', 'MERCADO EXEMPLO', 10000, 'compra'],
      ['2026-12-11', 'ANUIDADE TESTE', 2000, 'servico'],
    ]);
    expect(inv.meta.matchesTotal).toBe(true);
  });
});
