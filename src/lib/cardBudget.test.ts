// Orçamento por categoria visto do cartão (lote C). Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { budgetLevel, cardBudget } from './cardBudget';

const CARD = 'c1';
const tx = (id: string, date: string, cents: number, category: string, over: Partial<Transaction> = {}): Transaction => ({
  id, description: `Compra ${id}`, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category, date, cardId: CARD, ...over,
}) as Transaction;
/** Mesma compra, paga na conta (fora do cartão). */
const conta = (t: Transaction): Transaction => {
  const { cardId: _c, ...rest } = t;
  void _c;
  return { ...rest, accountId: 'conta' } as Transaction;
};
const budget = (category: string, reais: number, month = '2026-12') => ({ category, month, targetAmountCents: reais * 100 });

describe('budgetLevel', () => {
  it('80% acende o aviso, 100% estourou, a projeção conta', () => {
    expect(budgetLevel(7000, 7000, 10000)).toBe('ok');
    expect(budgetLevel(8000, 8000, 10000)).toBe('atencao');
    expect(budgetLevel(5000, 10000, 10000)).toBe('estourou');
    expect(budgetLevel(0, 0, 0)).toBe('ok');
  });
});

describe('cardBudget', () => {
  const txs = [
    tx('a1', '2026-12-03', 30000, 'Alimentação'),
    conta(tx('a2', '2026-12-05', 20000, 'Alimentação')),
    tx('s1', '2026-12-04', 10000, 'Saúde'),
    tx('s2', '2026-12-06', 2000, 'Saúde', { type: 'entrada', description: 'ESTORNO FARMACIA' }),
    tx('pg', '2026-12-08', 99999, 'Cartão', { cardId: CARD, paidInvoiceMonth: '2026-10', accountId: 'conta' }),
    // meses anteriores
    tx('l1', '2026-11-10', 40000, 'Lazer'), tx('l2', '2026-10-10', 20000, 'Lazer'),
    tx('v1', '2026-11-10', 5000, 'Vestuário'),
    conta(tx('o1', '2026-11-10', 90000, 'Moradia')),
    tx('x1', '2026-08-10', 70000, 'Educação'),
  ];

  it('orçamento do mês com a parte do cartão e estorno abatido', () => {
    const r = cardBudget(txs, [budget('Alimentação', 600), budget('Saúde', 100), budget('Saúde', 999, '2026-11')], CARD, '2026-12-10');
    expect(r.month).toBe('2026-12');
    expect(r.lines.map(l => [l.category, l.spentCents, l.cardCents, l.targetCents, l.usedPct, l.level])).toEqual([
      ['Alimentação', 50000, 30000, 60000, 83, 'estourou'],
      ['Saúde', 8000, 8000, 10000, 80, 'estourou'],
    ]);
  });

  it('projeção pelo ritmo do mês', () => {
    const r = cardBudget(txs, [budget('Alimentação', 2000)], CARD, '2026-12-10');
    // R$ 500 em 10 dias, 31 dias no mês
    expect(r.lines[0]?.projectedCents).toBe(155000);
    expect(r.lines[0]?.level).toBe('ok');
  });

  it('sugere orçamento para as categorias do cartão sem orçamento, pela média dos meses com gasto', () => {
    const r = cardBudget(txs, [budget('Alimentação', 600)], CARD, '2026-12-10');
    expect(r.suggestions.map(s => [s.category, s.averageCents, s.cardAverageCents, s.suggestedCents, s.months])).toEqual([
      ['Lazer', 30000, 30000, 33000, 2],
      ['Vestuário', 5000, 5000, 6000, 1],
    ]);
  });

  it('categoria sem gasto no cartão e meses fora da janela não viram sugestão', () => {
    const r = cardBudget(txs, [], CARD, '2026-12-10');
    expect(r.suggestions.map(s => s.category)).not.toContain('Moradia');
    expect(r.suggestions.map(s => s.category)).not.toContain('Educação');
  });

  it('sem orçamento e sem compras, nada a mostrar', () => {
    expect(cardBudget([], [], CARD, '2026-12-10')).toEqual({ month: '2026-12', lines: [], suggestions: [] });
  });
});
