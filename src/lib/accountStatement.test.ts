import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { accountMove, buildAccountStatement } from './accountStatement';

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: id, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', date: '2026-12-10', accountId: 'acc', ...over,
}) as Transaction;

describe('accountMove', () => {
  it('segue a regra do saldo da conta', () => {
    expect(accountMove(tx('e', { type: 'entrada' }), 'acc')?.deltaCents).toBe(10_000);
    expect(accountMove(tx('s', {}), 'acc')?.deltaCents).toBe(-10_000);
    expect(accountMove(tx('cartao', { cardId: 'c' }), 'acc')).toBeNull();
    expect(accountMove(tx('estorno', { type: 'entrada', cardId: 'c' }), 'acc')).toBeNull();
    expect(accountMove(tx('fatura', { cardId: 'c', paidInvoiceMonth: '2026-11' }), 'acc')).toMatchObject({ kind: 'fatura', deltaCents: -10_000 });
    expect(accountMove(tx('tin', { type: 'transferencia', fromAccountId: 'b', toAccountId: 'acc' }), 'acc')?.deltaCents).toBe(10_000);
    expect(accountMove(tx('tout', { type: 'transferencia', fromAccountId: 'acc', toAccountId: 'b' }), 'acc')?.deltaCents).toBe(-10_000);
    expect(accountMove(tx('outra', { accountId: 'b' }), 'acc')).toBeNull();
    expect(accountMove(tx('apagada', { deletedAt: '2026-12-11' } as Partial<Transaction>), 'acc')).toBeNull();
  });
});

describe('buildAccountStatement', () => {
  const transactions = [
    tx('salario', { type: 'entrada', date: '2026-12-05', value_cents: 500_000 as Centavos }),
    tx('mercado', { date: '2026-12-05', value_cents: 20_000 as Centavos }),
    tx('fatura', { date: '2026-12-10', cardId: 'c', paidInvoiceMonth: '2026-11', value_cents: 300_000 as Centavos }),
    tx('compraCartao', { date: '2026-12-11', cardId: 'c' }),
    tx('aluguel', { date: '2026-12-25', value_cents: 150_000 as Centavos }),
    tx('antes', { date: '2026-11-30', value_cents: 99_999 as Centavos }),
  ];
  const base = { accountId: 'acc', todayISO: '2026-12-19', transactions, openingDate: '2026-11-30', openingBalanceCents: 100_000 };

  it('saldo de cada dia sai para trás do saldo de hoje; previstos para frente', () => {
    const { days, rebuiltTodayCents } = buildAccountStatement({ ...base, todayBalanceCents: 280_000 });
    expect(days.map(d => [d.date, d.endBalanceCents, d.future])).toEqual([
      ['2026-12-25', 130_000, true],
      ['2026-12-10', 280_000, false],
      ['2026-12-05', 580_000, false],
    ]);
    expect(days[2]!.moves.map(m => m.tx.id)).toEqual(['salario', 'mercado']);
    expect(rebuiltTodayCents).toBe(280_000); // 100.000 + 500.000 − 20.000 − 300.000
  });

  it('aponta quando abertura + lançamentos não bate com o saldo de hoje', () => {
    expect(buildAccountStatement({ ...base, todayBalanceCents: 290_000 }).rebuiltTodayCents).toBe(280_000);
  });

  it('sem abertura conhecida não tenta reconstruir', () => {
    const { openingDate: _d, openingBalanceCents: _o, ...semAbertura } = base;
    expect(buildAccountStatement({ ...semAbertura, todayBalanceCents: 0 }).rebuiltTodayCents).toBeNull();
  });
});
