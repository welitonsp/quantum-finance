import { describe, it, expect } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import { computeBurnRate } from '../burnRate';

let n = 0;
const tx = (date: string, type: string, cents: number, extra: Partial<Transaction> = {}) =>
  ({ id: `t${n++}`, date, type, value_cents: cents, value: cents / 100, category: 'Outros', description: 'x', ...extra }) as unknown as Transaction;

const today = { y: 2026, m: 12, d: 2 };

describe('computeBurnRate', () => {
  it('lançamento do dia 1º conta no próprio mês (sem desvio de fuso)', () => {
    const r = computeBurnRate([tx('2026-12-01', 'saida', 10000)], 12, 2026, { y: 2026, m: 12, d: 20 });
    expect(r.gastoAteHojeCents).toBe(10000);
  });

  it('parcela com data futura não entra no gasto até hoje', () => {
    const r = computeBurnRate([tx('2026-12-02', 'saida', 5000), tx('2026-12-20', 'saida', 50000)], 12, 2026, today);
    expect(r.gastoAteHojeCents).toBe(5000);
  });

  it('pagamento de fatura e transferência não são gasto', () => {
    const r = computeBurnRate([
      tx('2026-12-01', 'saida', 5000),
      tx('2026-12-01', 'saida', 90000, { paidInvoiceMonth: '2026-11' }),
      tx('2026-12-01', 'transferencia', 70000),
    ], 12, 2026, { y: 2026, m: 12, d: 10 });
    expect(r.gastoAteHojeCents).toBe(5000);
  });

  it('nos primeiros dias usa a média dos 3 meses anteriores em vez de extrapolar', () => {
    const r = computeBurnRate([
      tx('2026-12-02', 'saida', 100000),          // gasto grande no dia 2
      tx('2026-09-10', 'saida', 300000),          // set (30 dias)
      tx('2026-10-10', 'saida', 310000),          // out (31)
      tx('2026-11-10', 'saida', 300000),          // nov (30)
    ], 12, 2026, today);
    expect(r.base).toBe('historico');
    expect(r.ritmoDiarioCents).toBe(10000);       // 910000 / 91 dias
    expect(r.projecaoFimMesCents).toBe(100000 + 10000 * 29);
  });

  it('sem histórico no início do mês, usa o ritmo do mês', () => {
    const r = computeBurnRate([tx('2026-12-02', 'saida', 2000)], 12, 2026, today);
    expect(r.base).toBe('mes');
    expect(r.ritmoDiarioCents).toBe(1000);
    expect(r.projecaoFimMesCents).toBe(2000 + 1000 * 29);
  });

  it('mês passado mostra o total real, sem dividir pelo dia de hoje', () => {
    const r = computeBurnRate([tx('2026-11-05', 'saida', 30000), tx('2026-11-06', 'entrada', 50000)], 11, 2026, today);
    expect(r.base).toBe('fechado');
    expect(r.projecaoFimMesCents).toBe(30000);
    expect(r.ritmoDiarioCents).toBe(1000);
    expect(r.saldoProjetadoCents).toBe(20000);
    expect(r.diasRestantes).toBe(0);
  });

  it('mês futuro não projeta gasto', () => {
    const r = computeBurnRate([tx('2027-01-05', 'saida', 30000)], 1, 2027, today);
    expect(r.base).toBe('futuro');
    expect(r.projecaoFimMesCents).toBe(0);
  });

  it('a partir do 7º dia usa o ritmo do próprio mês', () => {
    const r = computeBurnRate([tx('2026-12-03', 'saida', 70000), tx('2026-11-03', 'saida', 1)], 12, 2026, { y: 2026, m: 12, d: 7 });
    expect(r.base).toBe('mes');
    expect(r.ritmoDiarioCents).toBe(10000);
    expect(r.projecaoFimMesCents).toBe(70000 + 10000 * 24);
  });
});
