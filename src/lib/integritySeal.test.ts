import { describe, expect, it } from 'vitest';
import type { Account, Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { buildIntegritySeal, sealMatches, type SealInput } from './integritySeal';

let seq = 0;
const tx = (p: Partial<Transaction> & { cents: number }): Transaction => {
  const { cents, ...rest } = p;
  return { id: `t${++seq}`, description: 'X', type: 'saida', category: 'Outros', date: '2026-12-10', schemaVersion: 2, value_cents: cents as Centavos, source: 'ofx', ...rest } as Transaction;
};
const account = (p: Partial<Account> = {}): Account =>
  ({ id: 'a', name: 'Banco', type: 'corrente', balance: 0, openingBalance: 1000, openingDate: '2026-11-30', ...p } as Account);

const base = (p: Partial<SealInput>): SealInput => ({
  todayISO: '2026-12-20', accounts: [account()], cards: [{ id: 'c', closingDay: 28 }], transactions: [],
  balances: new Map([['a', 1000]]), unassignedCents: 0,
  month: { from: '2026-12-01', to: '2026-12-31', incomeCents: 0, expenseCents: 0 }, statements: [], ...p,
});
const find = (input: SealInput, id: string) => buildIntegritySeal(input).numbers.find(n => n.id === id)!;

describe('selo de integridade', () => {
  it('refaz o saldo com abertura, transferência e fatura, e ignora o que não entra na conta', () => {
    const n = find(base({
      balances: new Map([['a', 1000 + 5000 - 300 - 700 - 200]]),
      transactions: [
        tx({ cents: 5000, type: 'entrada', accountId: 'a' }),
        tx({ cents: 300, accountId: 'a', source: 'manual' }),
        tx({ cents: 700, accountId: 'a', cardId: 'c', paidInvoiceMonth: '2026-10' }),
        tx({ cents: 200, type: 'transferencia', fromAccountId: 'a', toAccountId: 'b' }),
        tx({ cents: 999, accountId: 'a', cardId: 'c' }),            // compra no cartão
        tx({ cents: 888, accountId: 'a', date: '2026-11-30' }),     // no dia da abertura
        tx({ cents: 777, accountId: 'a', date: '2026-12-21' }),     // futuro
        tx({ cents: 666, accountId: 'a', isDeleted: true }),
      ],
    }), 'conta:a');
    expect(sealMatches(n)).toBe(true);
    expect(n.parts.map(p => [p.label, p.cents])).toEqual([
      ['Saldo de abertura', 1000], ['Entradas', 5000], ['Saídas', -300], ['Pagamentos de fatura', -700], ['Transferências enviadas', -200],
    ]);
    expect(n.origins).toEqual([{ label: 'OFX', count: 3 }, { label: 'Manual', count: 1 }]);
  });

  it('mostra a diferença quando o banco diz outro valor', () => {
    const n = find(base({ balances: new Map([['a', 1001]]) }), 'conta:a');
    expect(sealMatches(n)).toBe(false);
    expect(n.shownCents - n.rebuiltCents).toBe(1);
  });

  it('receitas e gastos do mês seguem as regras do app', () => {
    const input = base({
      month: { from: '2026-12-01', to: '2026-12-31', incomeCents: 5000, expenseCents: 1000 - 100 + 400 },
      transactions: [
        tx({ cents: 5000, type: 'entrada', accountId: 'a', category: 'Salário' }),
        tx({ cents: 1000, cardId: 'c', category: 'Alimentação' }),
        tx({ cents: 100, type: 'entrada', cardId: 'c', description: 'ESTORNO LOJA', category: 'Alimentação' }),
        tx({ cents: 1000, accountId: 'a', cardId: 'c', paidInvoiceMonth: '2026-11' }),  // fatura com detalhe
        tx({ cents: 400, accountId: 'a', cardId: 'c', paidInvoiceMonth: '2026-08' }),   // fatura sem detalhe
        tx({ cents: 250, accountId: 'a', category: 'Investimento' }),
        tx({ cents: 60, type: 'entrada', accountId: 'a', description: 'CREDITO LIBERAD PIX' }),
        tx({ cents: 60, accountId: 'a', description: 'PIX CARTAO' }),
      ],
    });
    expect(find(input, 'receitas').rebuiltCents).toBe(5000);
    const spent = find(input, 'gastos');
    expect(sealMatches(spent)).toBe(true);
    expect(spent.parts[0]).toMatchObject({ label: 'Alimentação', cents: 900 });
  });

  it('separa lançamento sem conta e deixa conta de investimento de fora', () => {
    const result = buildIntegritySeal(base({
      accounts: [account(), account({ id: 'i', name: 'Fundo', type: 'investimento' })],
      balances: new Map([['a', 1000], ['i', 5]]), unassignedCents: -50,
      transactions: [tx({ cents: 50 }), tx({ cents: 900, cardId: 'c' })],
    }));
    expect(result.informedAccounts).toEqual(['Fundo']);
    expect(result.numbers.map(n => n.id)).toEqual(['conta:a', 'sem-conta', 'receitas', 'gastos']);
    expect(result.numbers.find(n => n.id === 'sem-conta')!.rebuiltCents).toBe(-50);
  });

  it('refaz a prova do extrato com os lançamentos de hoje, não com o valor antigo', () => {
    const input = base({
      transactions: [tx({ cents: 100, accountId: 'a', date: '2026-12-05' }), tx({ cents: 70, accountId: 'a', date: '2026-12-15' })],
      balances: new Map([['a', 830]]),
      statements: [{ accountId: 'a', date: '2026-12-10', statementCents: 900 }, { accountId: 'a', date: '2026-12-01', statementCents: 5 }],
    });
    expect(find(input, 'conta:a').statement).toEqual({ date: '2026-12-10', diffCents: 0 });
    expect(find({ ...input, statements: [] }, 'conta:a').statement).toBeNull();
    expect(find({ ...input, statements: [{ accountId: 'a', date: '2026-12-10', statementCents: 950 }] }, 'conta:a').statement?.diffCents).toBe(50);
  });

  it('conta os lançamentos sem valor em vez de tratá-los como zero', () => {
    const bad = tx({ cents: 1 });
    delete (bad as Partial<Transaction>).value_cents;
    expect(buildIntegritySeal(base({ transactions: [bad] })).invalidCount).toBe(1);
  });
});
