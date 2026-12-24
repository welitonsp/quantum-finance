// Para onde foi o dinheiro do cartão. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildCardStatement } from './cardStatement';
import { biggestChanges, cardSpending, groupResolver, spendByInvoice, spendGroup } from './cardSpending';

let n = 0;
const tx = (description: string, category: string, cents: number, date: string, over: Partial<Transaction> = {}): Transaction => ({
  id: `t${n += 1}`, description, category, value_cents: cents as Centavos, date, type: 'saida', cardId: 'c', schemaVersion: 2, ...over,
}) as Transaction;
const build = (transactions: Transaction[]) =>
  buildCardStatement({ cardId: 'c', closingDay: 29, dueDay: 5, transactions, todayISO: '2026-12-24' });

describe('spendGroup', () => {
  it.each([
    ['ATACADAO CENTRO', 'Alimentação', 'Mercado'],
    ['SUPERMERCADO FICTICIO', 'Alimentação', 'Mercado'],
    ['PANIFICADORA E MERCEARIA', 'Alimentação', 'Lanches e restaurantes'],
    ['ESKIMOATACADAO', 'Alimentação', 'Lanches e restaurantes'],
    ['PIZZARIA X', 'Restaurantes', 'Lanches e restaurantes'],
    ['MERCADOLIVRE*LOJA', 'Alimentação', 'Outros de alimentação'],
    ['FULANO DE TAL', 'Alimentação', 'Outros de alimentação'],
    ['QUALQUER', 'supermercado', 'Mercado'],
    ['SUPERMERCADO FICTICIO', 'Saúde', 'Saúde'],
    ['LOJA', 'Diversos', 'Sem categoria'],
    ['LOJA', 'Importado', 'Sem categoria'],
    ['LOJA', ' ', 'Sem categoria'],
    ['LOJA', 'Categoria minha', 'Categoria minha'],
  ])('%s em %s fica em %s', (description, category, group) => {
    expect(spendGroup({ description, category })).toBe(group);
  });
});

describe('cardSpending', () => {
  const invoices = build([
    tx('SUPERMERCADO A', 'Alimentação', 50_001, '2026-11-02'),
    tx('ESCOLA B 02/10', 'Educação', 30_000, '2026-11-03'),
    tx('AMAZONMKTPLC*LOJAGR 01/02', 'Lazer', 20_000, '2026-11-04'),
    tx('ESTORNO AMAZONMKTPLC*LOJAGRANDE', 'Reembolso', 5_000, '2026-11-05', { type: 'entrada' }),
    tx('ESTORNO LOJA SUMIDA', 'Reembolso', 1_000, '2026-11-06', { type: 'entrada' }),
    tx('FATURA', 'Pagamento de Fatura', 94_001, '2026-12-05', { paidInvoiceMonth: '2026-10', accountId: 'acc' }),
    tx('SUPERMERCADO A', 'Alimentação', 20_000, '2026-10-05'),
    tx('LOJA C', 'Vestuário', 9_000, '2026-10-06'),
  ]);
  const nov = invoices.find(i => i.competencia === '2026-10')!;
  const out = invoices.find(i => i.competencia === '2026-09')!;
  const groupOf = groupResolver(invoices);

  it('a soma dos grupos é o total da fatura; pagamento não conta e estorno abate o grupo da loja', () => {
    const s = cardSpending([nov], groupOf, out);
    expect(s.totalCents).toBe(nov.chargesCents - nov.creditsCents);
    expect(s.lines.map(l => [l.name, l.cents, l.count, l.previousCents])).toEqual([
      ['Mercado', 50_001, 1, 20_000],
      ['Educação', 30_000, 1, 0],
      ['Lazer', 15_000, 1, 0],
      ['Estornos', -1_000, 0, 0],
    ]);
    expect(s.previousTotalCents).toBe(29_000);
    expect(s.purchaseCount).toBe(3);
  });

  it('várias faturas somam sem comparação', () => {
    const s = cardSpending([nov, out], groupOf);
    expect(s.totalCents).toBe(94_001 + 29_000);
    expect(s.previousTotalCents).toBeNull();
  });

  it('valor de cada fatura, no total e de um grupo', () => {
    expect(spendByInvoice(invoices, groupOf).map(m => m.cents)).toEqual([29_000, 94_001]);
    expect(spendByInvoice(invoices, groupOf, 'Vestuário').map(m => m.cents)).toEqual([9_000, 0]);
  });

  it('acha o que mais subiu e o que mais caiu, inclusive o que sumiu', () => {
    const now = cardSpending([nov], groupOf).lines;
    const before = cardSpending([out], groupOf).lines;
    expect(biggestChanges(now, before)).toEqual({
      up: { name: 'Mercado', diffCents: 30_001 }, down: { name: 'Vestuário', diffCents: -9_000 },
    });
    expect(biggestChanges(now, now)).toEqual({ up: null, down: null });
  });
});
