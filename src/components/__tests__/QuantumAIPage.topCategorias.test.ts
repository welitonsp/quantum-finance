import { describe, expect, it } from 'vitest';
import { groupByCategory } from '../QuantumAIPage';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

const saida = (category: string, date: string, cents: number): Transaction =>
  ({ id: `${category}-${date}`, type: 'saida', category, date, value_cents: cents as Centavos, schemaVersion: 2 }) as Transaction;

describe('Top Categorias do Mês', () => {
  const now = new Date(2026, 11, 3, 9, 0, 0); // 3/12/2026, 09:00 local

  it('ignora parcelas com data depois de hoje e mantém as de hoje', () => {
    const top = groupByCategory([
      saida('Mercado', '2026-12-03', 30000),
      saida('Eletrônicos', '2026-12-20', 900000),
    ], now);
    expect(top).toEqual([{ cat: 'Mercado', total: 300 }]);
  });
});
