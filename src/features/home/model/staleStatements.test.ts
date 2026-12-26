// Extratos atrasados: última data por conta e cartão. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import { daysBetweenISO, staleStatements, type StatementSource } from './staleStatements';

let seq = 0;
const tx = (date: string, extra: Partial<Transaction>): Transaction => {
  seq += 1;
  return { id: `t${seq}`, date, type: 'saida', value_cents: 1000 as Centavos, category: 'X', description: 'x', ...extra } as Transaction;
};
const sources: StatementSource[] = [
  { kind: 'account', id: 'a1', name: 'Itaú' },
  { kind: 'card', id: 'c1', name: 'Personalite' },
  { kind: 'account', id: 'a2', name: 'Poupança nova' },
];

describe('staleStatements', () => {
  it('lista conta e cartão com mais de 7 dias, do mais atrasado para o menos', () => {
    const out = staleStatements([
      tx('2026-12-03', { accountId: 'a1' }),
      tx('2026-11-26', { cardId: 'c1' }),
    ], sources, '2026-12-24');
    expect(out).toEqual([
      { kind: 'card', id: 'c1', name: 'Personalite', lastDate: '2026-11-26', days: 28 },
      { kind: 'account', id: 'a1', name: 'Itaú', lastDate: '2026-12-03', days: 21 },
    ]);
  });

  it('não avisa com 7 dias ou menos', () => {
    expect(staleStatements([tx('2026-12-17', { accountId: 'a1' })], sources, '2026-12-24')).toEqual([]);
  });

  it('no cartão, o pagamento da fatura não conta como compra nova (conta para a conta)', () => {
    const out = staleStatements([
      tx('2026-11-20', { cardId: 'c1' }),
      tx('2026-12-22', { cardId: 'c1', accountId: 'a1', paidInvoiceMonth: '2026-11' }),
    ], sources, '2026-12-24');
    expect(out.map(s => s.kind)).toEqual(['card']);
  });

  it('ignora lançamento futuro e apagado, e fonte sem lançamento nenhum', () => {
    const out = staleStatements([
      tx('2026-12-01', { accountId: 'a1' }),
      tx('2027-01-05', { accountId: 'a1' }),
      tx('2026-12-23', { accountId: 'a1', isDeleted: true }),
    ], sources, '2026-12-24');
    expect(out).toEqual([{ kind: 'account', id: 'a1', name: 'Itaú', lastDate: '2026-12-01', days: 23 }]);
  });

  it('transferência conta para as duas contas', () => {
    const out = staleStatements([
      tx('2026-12-22', { type: 'transferencia', fromAccountId: 'a1', toAccountId: 'a2' }),
    ], sources, '2026-12-24');
    expect(out).toEqual([]);
  });

  it('conta dias pela data civil', () => {
    expect(daysBetweenISO('2026-12-31', '2027-01-01')).toBe(1);
  });
});
