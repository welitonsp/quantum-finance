// Assinaturas e lojas do cartão (lote E). Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement } from './cardStatement';
import { cardSubscriptions, invoicesInPeriod, merchantKey, merchantLabel, topMerchants } from './cardMerchants';

const tx = (id: string, date: string, cents: number, description: string, over: Partial<Transaction> = {}): Transaction => ({
  id, description, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Lazer', date, cardId: 'c1', ...over,
}) as Transaction;

// Fecha dia 29, vence dia 10. Hoje 20/12/2026: fatura atual = 2026-11 (30/11 a 28/12).
const statement = (transactions: Transaction[]) =>
  buildCardStatement({ cardId: 'c1', closingDay: 29, dueDay: 10, transactions, todayISO: '2026-12-20' });

describe('merchantKey', () => {
  it('junta variações da mesma loja', () => {
    expect(merchantKey('PAYPAL *NETFLIX.COM')).toBe('NETFLIX');
    expect(merchantKey('Netflix.com')).toBe('NETFLIX');
    expect(merchantKey('SUPERMERCADO BRETAS FILIAL 12')).toBe('SUPERMERCADO BRETAS');
    expect(merchantKey('LOJA AZUL 02/10')).toBe('LOJA AZUL');
    expect(merchantKey('ESTORNO LOJA AZUL')).toBe('LOJA AZUL');
    expect(merchantKey('IFD*RESTAURANTE BOM')).toBe('IFOOD');
    expect(merchantKey('Farmácia São João')).toBe('FARMACIA SAO');
    expect(merchantKey('CAFE DO PONTO')).toBe('CAFE DO PONTO');
    expect(merchantKey('DA VINCI RESTAURANTE')).toBe('VINCI RESTAURANTE');
  });

  it('nome para mostrar', () => {
    expect(merchantLabel('SUPERMERCADO BRETAS')).toBe('Supermercado Bretas');
    expect(merchantLabel('IFOOD')).toBe('iFood');
    expect(merchantLabel('CAFE DO PONTO')).toBe('Cafe do Ponto');
  });
});

describe('cardSubscriptions', () => {
  it('acha cobrança mensal, mostra aumento e soma por mês e por ano', () => {
    const s = cardSubscriptions(statement([
      tx('n1', '2026-10-12', 3990, 'NETFLIX.COM'),
      tx('n2', '2026-11-12', 3990, 'NETFLIX.COM'),
      tx('n3', '2026-12-12', 4490, 'PAYPAL *NETFLIX.COM'),
      tx('s1', '2026-11-05', 2190, 'SPOTIFY P1234', { category: 'Assinaturas' }),
      tx('s2', '2026-12-05', 2190, 'SPOTIFY P5678', { category: 'Assinaturas' }),
    ]), '2026-11');
    expect(s.items.map(i => [i.name, i.lastCents, i.previousCents, i.day, i.months, i.pending])).toEqual([
      ['Netflix', 4490, 3990, 12, 3, false],
      ['Spotify', 2190, null, 5, 2, false],
    ]);
    expect(s.monthlyCents).toBe(6680);
    expect(s.yearlyCents).toBe(80160);
  });

  it('deixa de fora compra solta, várias por mês, parcelas e valores muito diferentes', () => {
    const s = cardSubscriptions(statement([
      tx('a', '2026-12-02', 5000, 'LOJA UNICA'),
      tx('u1', '2026-11-03', 2000, 'UBER TRIP'), tx('u2', '2026-11-04', 2500, 'UBER TRIP'),
      tx('u3', '2026-12-03', 2000, 'UBER TRIP'), tx('u4', '2026-12-04', 2500, 'UBER TRIP'),
      tx('p1', '2026-11-08', 10000, 'MOVEIS 01/03'), tx('p2', '2026-12-08', 10000, 'MOVEIS 02/03'),
      tx('m1', '2026-11-09', 1000, 'MERCADO X'), tx('m2', '2026-12-09', 9000, 'MERCADO X'),
      tx('g1', '2026-11-03', 20000, 'POSTO SHELL'), tx('g2', '2026-12-17', 21000, 'POSTO SHELL'),
    ]), '2026-11');
    expect(s.items).toEqual([]);
  });

  it('lançamento dividido entre categorias conta como uma cobrança só', () => {
    const s = cardSubscriptions(statement([
      tx('d1', '2026-11-10', 3000, 'COMBO TV', { splitGroupId: 'g1', category: 'Lazer' }),
      tx('d2', '2026-11-10', 3000, 'COMBO TV', { splitGroupId: 'g1', category: 'Educação' }),
      tx('d3', '2026-12-10', 3000, 'COMBO TV', { splitGroupId: 'g2', category: 'Lazer' }),
      tx('d4', '2026-12-10', 3000, 'COMBO TV', { splitGroupId: 'g2', category: 'Educação' }),
    ]), '2026-11');
    expect(s.items.map(i => [i.name, i.lastCents])).toEqual([['Combo Tv', 6000]]);
  });

  it('marca como pendente quando ainda não veio na fatura atual e ignora a que parou', () => {
    const s = cardSubscriptions(statement([
      tx('g1', '2026-10-20', 1990, 'GLOBOPLAY'), tx('g2', '2026-11-20', 1990, 'GLOBOPLAY'),
      tx('d1', '2026-08-15', 2790, 'DISNEY PLUS'), tx('d2', '2026-09-15', 2790, 'DISNEY PLUS'),
    ]), '2026-11');
    expect(s.items.map(i => [i.name, i.pending])).toEqual([['Globoplay', true]]);
  });
});

describe('topMerchants', () => {
  const inv = statement([
    tx('a1', '2026-12-02', 30000, 'SUPERMERCADO BRETAS FILIAL 1'),
    tx('a2', '2026-12-09', 20000, 'SUPERMERCADO BRETAS FILIAL 2'),
    tx('b1', '2026-12-03', 15000, 'POSTO SHELL'),
    tx('b2', '2026-12-04', 5000, 'ESTORNO POSTO SHELL', { type: 'entrada' }),
    tx('c1', '2026-12-05', 1500, 'PADARIA PAO'),
    tx('c2', '2026-12-06', 1200, 'PADARIA PAO'),
    tx('x1', '2026-10-05', 99900, 'LOJA ANTIGA'),
  ]);

  it('soma por loja com estorno abatido, maior primeiro', () => {
    const r = topMerchants(invoicesInPeriod(inv, '2026-11', 1));
    expect(r.top.map(l => [l.name, l.totalCents, l.count, l.averageCents, l.sharePct])).toEqual([
      ['Supermercado Bretas', 50000, 2, 25000, 80],
      ['Posto Shell', 10000, 1, 15000, 16],
      ['Padaria Pao', 2700, 2, 1350, 4],
    ]);
    expect(r.totalCents).toBe(62700);
    expect(r.merchantCount).toBe(3);
  });

  it('pequenos gastos de até R$ 30,00', () => {
    const r = topMerchants(invoicesInPeriod(inv, '2026-11', 1));
    expect(r.small).toEqual({ count: 2, totalCents: 2700, sharePct: 4, limitCents: 3000 });
  });

  it('estorno de compra antiga abate do total do período', () => {
    const r = topMerchants(invoicesInPeriod(statement([
      tx('m1', '2026-12-02', 20000, 'SUPERMERCADO BOM'),
      tx('v1', '2026-09-02', 10000, 'LOJA VELHA'),
      tx('v2', '2026-12-03', 10000, 'ESTORNO LOJA VELHA', { type: 'entrada' }),
    ]), '2026-11', 1));
    expect(r.totalCents).toBe(10000);
    expect(r.top.map(l => [l.name, l.totalCents, l.sharePct])).toEqual([['Supermercado Bom', 20000, 100]]);
  });

  it('lançamento dividido não vira dois pequenos gastos', () => {
    const r = topMerchants(statement([
      tx('s1', '2026-12-02', 3000, 'LOJA X', { splitGroupId: 'g1' }),
      tx('s2', '2026-12-02', 3000, 'LOJA X', { splitGroupId: 'g1', category: 'Casa' }),
    ]));
    expect(r.top.map(l => [l.name, l.totalCents, l.count, l.averageCents])).toEqual([['Loja X', 6000, 1, 6000]]);
    expect(r.small.count).toBe(0);
  });

  it('período maior inclui faturas antigas e corta no limite', () => {
    const r = topMerchants(invoicesInPeriod(inv, '2026-11', 3), 2);
    expect(r.top.map(l => l.name)).toEqual(['Loja Antiga', 'Supermercado Bretas']);
    expect(r.merchantCount).toBe(4);
  });
});
