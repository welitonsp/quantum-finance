import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { ParsedTransaction } from './importTypes';
import { categoryFromEarlierInstallment, earlierInstallmentPeriod } from './installmentCategory';

const row = (description: string, extra: Record<string, unknown> = {}) => ({
  id: description, description, type: 'saida', category: 'Eletrônicos', date: '2026-11-11', cardId: 'c1', value_cents: 5990, ...extra,
});
const tx = (description: string, extra = {}) => row(description, { category: 'Importado', date: '2026-12-11', ...extra }) as unknown as ParsedTransaction;
const find = (current: ParsedTransaction, ...history: object[]) =>
  categoryFromEarlierInstallment(current, history as unknown as Transaction[]);

describe('categoryFromEarlierInstallment', () => {
  it('usa a parcela anterior mais próxima da mesma compra', () => {
    expect(find(tx('LOJA 04/10'), row('LOJA 03/10'), row('LOJA 02/10', { category: 'Lazer' }))).toBe('Eletrônicos');
    expect(find(tx('LOJA 03/03', { value_cents: 5992 }), row('LOJA 02/03'))).toBe('Eletrônicos');
  });

  it('não confunde com outra compra, outro cartão, linha excluída ou sem classificação', () => {
    const current = tx('LOJA 04/10');
    for (const other of [
      row('LOJA 03/12'), row('OUTRA 03/10'), row('LOJA 03/10', { value_cents: 9000 }), row('LOJA 03/10', { cardId: 'c2' }),
      row('LOJA 03/10', { isDeleted: true }), row('LOJA 03/10', { category: 'Importado' }), row('LOJA 05/10'), row('LOJA'),
    ]) expect(find(current, other)).toBeUndefined();
  });

  it('não adivinha quando duas compras iguais têm categorias diferentes', () => {
    expect(find(tx('LOJA 04/10'), row('LOJA 03/10'), row('LOJA 03/10', { category: 'Lazer' }))).toBeUndefined();
  });

  it('primeira parcela, compra à vista e estorno não procuram', () => {
    expect(find(tx('LOJA 01/10'), row('LOJA 01/10'))).toBeUndefined();
    expect(find(tx('LOJA'), row('LOJA 01/10'))).toBeUndefined();
    expect(find(tx('LOJA 04/10', { type: 'entrada' }), row('LOJA 03/10'))).toBeUndefined();
  });
});

describe('earlierInstallmentPeriod', () => {
  it('olha o mês anterior às parcelas, e nada quando não há parcela', () => {
    expect(earlierInstallmentPeriod([tx('LOJA 04/10'), tx('LOJA 02/02', { date: '2026-12-20' })]))
      .toEqual({ cardId: 'c1', start: '2026-11-06', end: '2026-12-20' });
    expect(earlierInstallmentPeriod([tx('LOJA'), tx('LOJA 01/10')])).toBeNull();
  });
});
