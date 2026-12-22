// Gestão do cartão: raio-X da fatura e limite e datas. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement } from './cardStatement';
import { cardLimitAndDates, categoryEvolution, changePct, daysBetween, invoiceBreakdown, limitLevel } from './cardInsights';

const tx = (id: string, date: string, cents: number, category: string, over: Partial<Transaction> = {}): Transaction => ({
  id, description: `Compra ${id}`, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category, date, cardId: 'c1', ...over,
}) as Transaction;

// Fecha dia 29, vence dia 10. Competência = mês de início da janela.
const txs = [
  // fatura 2026-11 (30/11 a 28/12)
  tx('a1', '2026-12-02', 30000, 'Alimentação'),
  tx('a2', '2026-12-05', 10000, 'Alimentação'),
  tx('s1', '2026-12-06', 15000, 'Saúde'),
  tx('e1', '2026-12-07', 5000, 'Saúde', { type: 'entrada', description: 'ESTORNO FARMACIA' }),
  tx('l1', '2026-12-08', 8000, 'Lazer'),
  // fatura 2026-10
  tx('b1', '2026-11-02', 20000, 'Alimentação'),
  tx('b2', '2026-11-03', 12000, 'Saúde'),
  // fatura 2026-09
  tx('c1', '2026-10-02', 40000, 'Alimentação'),
  // fatura 2026-08
  tx('d1', '2026-09-02', 10000, 'Vestuário'),
  // fatura 2026-07: fora da média (4 meses antes)
  tx('x1', '2026-08-02', 99999, 'Alimentação'),
];

const invoices = buildCardStatement({ cardId: 'c1', closingDay: 29, dueDay: 10, transactions: txs, todayISO: '2026-12-20' });
const current = invoices.find(i => i.competencia === '2026-11')!;

describe('invoiceBreakdown', () => {
  const b = invoiceBreakdown(invoices, current);

  it('soma por categoria, estorno abatido, maior primeiro', () => {
    expect(b.totalCents).toBe(58000);
    expect(b.categories.map(c => [c.category, c.cents, c.count])).toEqual([
      ['Alimentação', 40000, 2],
      ['Saúde', 10000, 1],
      ['Lazer', 8000, 1],
    ]);
  });

  it('parte de cada categoria na fatura', () => {
    expect(b.categories.map(c => c.sharePct)).toEqual([69, 17, 14]);
  });

  it('compara com a fatura anterior (categoria que não existia lá conta zero)', () => {
    expect(b.previousTotalCents).toBe(32000);
    expect(b.categories.find(c => c.category === 'Alimentação')?.previousCents).toBe(20000);
    expect(b.categories.find(c => c.category === 'Lazer')?.previousCents).toBe(0);
  });

  it('média das 3 faturas anteriores, sem a de 4 meses antes', () => {
    expect(b.averageOf).toBe(3);
    expect(b.averageTotalCents).toBe(Math.round((32000 + 40000 + 10000) / 3));
    expect(b.categories.find(c => c.category === 'Alimentação')?.averageCents).toBe(20000);
  });

  it('guarda as compras de cada categoria para abrir', () => {
    expect(b.categories.find(c => c.category === 'Saúde')?.purchases.map(t => t.id)).toEqual(['e1', 's1']);
  });

  it('sem fatura anterior com compras, nada para comparar', () => {
    const oldest = invoices.find(i => i.competencia === '2026-07')!;
    const first = invoiceBreakdown(invoices, oldest);
    expect(first.previousTotalCents).toBeNull();
    expect(first.averageTotalCents).toBeNull();
    expect(first.categories[0]?.previousCents).toBeNull();
  });

  it('compra sem categoria entra em Diversos', () => {
    const inv = buildCardStatement({ cardId: 'c1', closingDay: 29, dueDay: 10, transactions: [tx('z', '2026-12-02', 100, '')], todayISO: '2026-12-20' });
    expect(invoiceBreakdown(inv, inv[0]!).categories[0]?.category).toBe('Diversos');
  });
});

describe('changePct', () => {
  it('variação em % arredondada; sem base, nada', () => {
    expect(changePct(58000, 32000)).toBe(81);
    expect(changePct(10000, 20000)).toBe(-50);
    expect(changePct(100, null)).toBeNull();
    expect(changePct(100, 0)).toBeNull();
  });
});

describe('cardLimitAndDates', () => {
  const base = { limitCents: 1_000_000, openTotalCents: 250_000, closingDay: 29, dueDay: 10 };

  it('uso do limite com as faixas de cor', () => {
    expect(cardLimitAndDates(base, '2026-12-20')).toMatchObject({ usedPct: 25, level: 'baixo', availableCents: 750_000 });
    expect(limitLevel(33)).toBe('baixo');
    expect(limitLevel(34)).toBe('medio');
    expect(limitLevel(89)).toBe('medio');
    expect(limitLevel(90)).toBe('alto');
    expect(cardLimitAndDates({ ...base, openTotalCents: 1_200_000 }, '2026-12-20')).toMatchObject({ usedPct: 120, level: 'alto', availableCents: 0 });
  });

  it('próximo fechamento e vencimento da fatura atual', () => {
    const r = cardLimitAndDates(base, '2026-12-20');
    expect(r).toMatchObject({ closingDateISO: '2026-12-29', daysToClosing: 9, dueDateISO: '2027-01-10', daysToDue: 21 });
  });

  it('no dia do fechamento a fatura atual já é a seguinte', () => {
    const r = cardLimitAndDates(base, '2026-12-29');
    expect(r.closingDateISO).toBe('2027-01-29');
    expect(r.dueDateISO).toBe('2027-02-10');
  });

  it('fatura fechada ainda a pagar vence antes: é ela que aparece', () => {
    const r = cardLimitAndDates({ ...base, closedDueDateISO: '2027-01-10' }, '2027-01-02');
    expect(r.dueDateISO).toBe('2027-01-10');
    expect(r.daysToDue).toBe(8);
  });

  it('melhor dia de compra é o dia do fechamento, com o vencimento um mês adiante', () => {
    const r = cardLimitAndDates(base, '2026-12-20');
    expect(r.bestDay).toBe(29);
    expect(r.bestDayDueISO).toBe('2027-02-10');
  });

  it('fechamento 31 em fevereiro: melhor dia é o último dia do mês', () => {
    const r = cardLimitAndDates({ ...base, closingDay: 31 }, '2027-02-20');
    expect(r.closingDateISO).toBe('2027-02-28');
    expect(r.bestDay).toBe(28);
  });

  it('sem limite cadastrado não divide por zero', () => {
    expect(cardLimitAndDates({ ...base, limitCents: 0 }, '2026-12-20').usedPct).toBe(0);
  });
});

describe('daysBetween', () => {
  it('conta dias corridos atravessando o ano', () => {
    expect(daysBetween('2026-12-31', '2027-01-01')).toBe(1);
    expect(daysBetween('2026-12-20', '2026-12-20')).toBe(0);
  });
});

describe('categoryEvolution', () => {
  // atual = 2026-11 (hoje 20/12, fecha 29). Faturas 2026-07..2026-11 têm compras.
  const withFuture = [
    ...txs,
    // parcelas futuras: 2026-12 e 2027-01
    tx('f1', '2026-12-30', 7000, 'Educação'),
    tx('f2', '2027-01-30', 7000, 'Educação'),
  ];
  const inv = buildCardStatement({ cardId: 'c1', closingDay: 29, dueDay: 10, transactions: withFuture, todayISO: '2026-12-20' });

  it('6 meses: começa na primeira fatura com compras e mostra as futuras', () => {
    const e = categoryEvolution(inv, '2026-11', 6);
    expect(e.months.map(m => [m.competencia, m.kind])).toEqual([
      ['2026-07', 'passada'], ['2026-08', 'passada'], ['2026-09', 'passada'], ['2026-10', 'passada'],
      ['2026-11', 'atual'], ['2026-12', 'futura'], ['2027-01', 'futura'],
    ]);
    expect(e.months[0]?.label).toBe('set/26');
  });

  it('janela menor deixa as faturas antigas de fora', () => {
    const e = categoryEvolution(inv, '2026-11', 3);
    expect(e.months[0]?.competencia).toBe('2026-09');
  });

  it('categorias pelo total do período, estorno abatido; além do limite vira Outras', () => {
    const e = categoryEvolution(inv, '2026-11', 6, 3);
    expect(e.categories).toEqual(['Alimentação', 'Saúde', 'Outras']);
    const atual = e.months.find(m => m.kind === 'atual')!;
    expect(atual.byCategory).toEqual({ 'Alimentação': 40000, 'Saúde': 10000, 'Outras': 8000 });
    expect(atual.totalCents).toBe(58000);
  });

  it('atual x média das faturas passadas', () => {
    const e = categoryEvolution(inv, '2026-11', 6);
    expect(e.currentCents).toBe(58000);
    expect(e.averageOf).toBe(4);
    expect(e.averageCents).toBe(Math.round((99999 + 10000 + 40000 + 32000) / 4));
  });

  it('fatura passada zerada por estorno entra na média', () => {
    const st = buildCardStatement({
      cardId: 'c1', closingDay: 29, dueDay: 10, todayISO: '2026-12-20',
      transactions: [
        tx('p1', '2026-10-02', 10000, 'Lazer'),
        tx('p2', '2026-11-02', 4000, 'Lazer'),
        tx('p3', '2026-11-03', 4000, 'Lazer', { type: 'entrada', description: 'ESTORNO LOJA' }),
        tx('p4', '2026-12-02', 10000, 'Lazer'),
      ],
    });
    const e = categoryEvolution(st, '2026-11', 6);
    expect(e.averageOf).toBe(2);
    expect(e.averageCents).toBe(5000);
  });

  it('fatura só com estorno entra no período e na sua categoria', () => {
    const st = buildCardStatement({
      cardId: 'c1', closingDay: 29, dueDay: 10, todayISO: '2026-12-20',
      transactions: [
        tx('r1', '2026-11-02', 10000, 'Lazer'),
        tx('r2', '2026-12-02', 3000, 'Saúde', { type: 'entrada', description: 'ESTORNO FARMACIA' }),
      ],
    });
    const e = categoryEvolution(st, '2026-11', 6);
    expect(e.categories).toEqual(['Lazer', 'Saúde']);
    const atual = e.months.find(m => m.kind === 'atual')!;
    expect(atual.byCategory).toEqual({ Lazer: 0, 'Saúde': -3000 });
    expect(atual.totalCents).toBe(-3000);
    const soEstorno = buildCardStatement({
      cardId: 'c1', closingDay: 29, dueDay: 10, todayISO: '2026-12-20',
      transactions: [tx('r3', '2026-12-02', 3000, 'Saúde', { type: 'entrada', description: 'ESTORNO FARMACIA' })],
    });
    expect(categoryEvolution(soEstorno, '2026-11', 6).months).toHaveLength(1);
  });

  it('categoria do usuário chamada Outras não duplica o balde agregado', () => {
    const st = buildCardStatement({
      cardId: 'c1', closingDay: 29, dueDay: 10, todayISO: '2026-12-20',
      transactions: [
        tx('o1', '2026-12-02', 6000, 'Alimentação'),
        tx('o2', '2026-12-02', 5000, 'Outras'),
        tx('o3', '2026-12-02', 4000, 'Saúde'),
        tx('o4', '2026-12-02', 3000, 'Lazer'),
        tx('o5', '2026-12-02', 2000, 'Moradia'),
        tx('o6', '2026-12-02', 1000, 'Vestuário'),
      ],
    });
    const e = categoryEvolution(st, '2026-11', 6);
    expect(e.categories).toEqual(['Alimentação', 'Saúde', 'Lazer', 'Moradia', 'Outras']);
    const atual = e.months.find(m => m.kind === 'atual')!;
    expect(atual.byCategory['Outras']).toBe(6000);
    expect(Object.values(atual.byCategory).reduce((a, b) => a + b, 0)).toBe(atual.totalCents);
    expect(atual.totalCents).toBe(21000);
  });

  it('mês sem fatura no meio vira barra zerada com o rótulo certo', () => {
    const gap = buildCardStatement({
      cardId: 'c1', closingDay: 29, dueDay: 10, todayISO: '2026-12-20',
      transactions: [tx('g1', '2026-10-02', 1000, 'Lazer'), tx('g2', '2026-12-02', 2000, 'Lazer')],
    });
    const e = categoryEvolution(gap, '2026-11', 6);
    expect(e.months.map(m => [m.label, m.totalCents])).toEqual([['nov/26', 1000], ['dez/26', 0], ['jan/27', 2000]]);
  });

  it('sem compras: vazio', () => {
    expect(categoryEvolution([], '2026-11')).toEqual({ categories: [], months: [], currentCents: null, averageCents: null, averageOf: 0 });
  });
});
