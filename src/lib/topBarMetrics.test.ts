import { describe, expect, it } from 'vitest';

import { computeTopBarMetrics } from './topBarMetrics';
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';

function tx(id: string, type: Transaction['type'], cents: number, date: string, extra: Partial<Transaction> = {}): Transaction {
  return { id, description: 'x', value_cents: cents as Centavos, schemaVersion: 2, type, category: 'Diversos', date, ...extra } as Transaction;
}

const today = { y: 2026, m: 12, d: 4 };
// Outubro: R$ 9.300 de gasto em 31 dias = R$ 300/dia. Setembro e novembro iguais.
const history = [
  tx('s', 'saida', 900000, '2026-09-10'),
  tx('o', 'saida', 930000, '2026-10-10'),
  tx('n', 'saida', 900000, '2026-11-10'),
  tx('sal', 'entrada', 1100000, '2026-10-05'),
];

describe('computeTopBarMetrics', () => {
  it('mês fechado: 100% do mês e ritmo pelos dias do próprio mês (não pelo dia de hoje)', () => {
    const r = computeTopBarMetrics(history, 4540906, 10, 2026, today);
    expect(r.percentDoMes).toBe(100);
    expect(r.burnRateCents).toBe(30000);
  });

  it('dias p/ zero usa o saldo do caixa e o ritmo de hoje (média dos 3 meses nos primeiros dias)', () => {
    // Média de set–nov: (9.000 + 9.300 + 9.000) / (30 + 31 + 30) = R$ 300/dia.
    const r = computeTopBarMetrics(history, 4540906, 10, 2026, today);
    expect(r.diasParaZero).toBe(151);
    // Mesmo resultado olhando outro mês no topo.
    expect(computeTopBarMetrics(history, 4540906, 11, 2026, today).diasParaZero).toBe(151);
  });

  it('liberdade diária divide o saldo pelos dias que faltam no mês corrente', () => {
    const r = computeTopBarMetrics(history, 270000, 12, 2026, today);
    expect(r.liberdadeDiariaCents).toBe(10000); // R$ 2.700 / 27 dias
    expect(r.percentDoMes).toBe(13);
  });

  it('pagamento de fatura e transferência não entram no ritmo', () => {
    const r = computeTopBarMetrics([
      tx('f', 'saida', 500000, '2026-10-12', { paidInvoiceMonth: '2026-09' }),
      tx('t', 'transferencia', 300000, '2026-10-13'),
      tx('o', 'saida', 31000, '2026-10-14'),
    ], 100000, 10, 2026, today);
    expect(r.burnRateCents).toBe(1000);
  });

  it('mês futuro não tem ritmo; sem saldo conhecido não calcula dias p/ zero', () => {
    const r = computeTopBarMetrics(history, null, 1, 2027, today);
    expect(r.burnRateCents).toBe(0);
    expect(r.percentDoMes).toBe(0);
    expect(r.diasParaZero).toBeNull();
    expect(r.liberdadeDiariaCents).toBeNull();
  });

  it('saldo negativo zera os dias; sem gasto e saldo positivo é estável', () => {
    expect(computeTopBarMetrics(history, -5000, 12, 2026, today).diasParaZero).toBe(0);
    expect(computeTopBarMetrics([], 5000, 12, 2026, today).diasParaZero).toBe(Infinity);
  });
});
