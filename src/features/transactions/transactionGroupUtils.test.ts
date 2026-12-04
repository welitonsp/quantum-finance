import { describe, it, expect } from 'vitest';
import { parseBRLToCents, calculateTransactionTotalsCents } from './transactionGroupUtils';
import type { Transaction } from '../../shared/types/transaction';

describe('parseBRLToCents', () => {
  it('converte "10,50" para 1050', () => {
    expect(parseBRLToCents('10,50')).toBe(1050);
  });

  it('converte "1.234,56" para 123456', () => {
    expect(parseBRLToCents('1.234,56')).toBe(123456);
  });

  it('converte "R$ 1.234,56" para 123456', () => {
    expect(parseBRLToCents('R$ 1.234,56')).toBe(123456);
  });

  it('converte inteiro "50" para 5000', () => {
    expect(parseBRLToCents('50')).toBe(5000);
  });

  it('converte "1.234" (milhar sem decimal) para 123400', () => {
    expect(parseBRLToCents('1.234')).toBe(123400);
  });

  it('retorna null para string vazia', () => {
    expect(parseBRLToCents('')).toBeNull();
  });

  it('retorna null para formato inválido com letras', () => {
    expect(parseBRLToCents('50abc')).toBeNull();
  });

  it('retorna null para valor negativo', () => {
    expect(parseBRLToCents('-50')).toBeNull();
  });

  it('retorna null para formato US (ponto como decimal)', () => {
    expect(parseBRLToCents('1,234.56')).toBeNull();
  });
});

describe('calculateTransactionTotalsCents', () => {
  const tx = (type: string, value_cents: number) =>
    ({ type, value_cents, value: value_cents / 100, schemaVersion: 2 }) as unknown as Transaction;

  it('transferência entre contas próprias não conta como saída nem entrada', () => {
    const t = calculateTransactionTotalsCents([tx('saida', 50000), tx('transferencia', 10000), tx('entrada', 20000)]);
    expect(t.totalOutCents).toBe(50000);
    expect(t.totalInCents).toBe(20000);
    expect(t.netCents).toBe(-30000);
  });

  it('só transferências: tudo zero', () => {
    expect(calculateTransactionTotalsCents([tx('transferencia', 10000)])).toEqual({ totalInCents: 0, totalOutCents: 0, investedCents: 0, netCents: 0 });
  });
});

describe('calculateTransactionTotalsCents — aplicação e resgate à parte', () => {
  const tx = (type: string, value_cents: number, description: string, category = 'Diversos') =>
    ({ type, value_cents, schemaVersion: 2, description, category }) as unknown as Transaction;

  it('aplicação não é saída e resgate não é entrada; ficam em "Investido" e o saldo é o do caixa', () => {
    const r = calculateTransactionTotalsCents([
      tx('entrada', 1100000, 'TED SALARIO'),
      tx('saida', 450000, 'APLICACAO OPLONGBI'),
      tx('entrada', 100000, 'RESGATE CDB'),
      tx('saida', 300000, 'DA CLARO'),
    ]);
    expect(r.totalInCents).toBe(1100000);
    expect(r.totalOutCents).toBe(300000);
    expect(r.investedCents).toBe(350000);
    expect(r.netCents).toBe(1100000 + 100000 - 450000 - 300000);
  });

  it('rendimento da aplicação automática continua como entrada', () => {
    const r = calculateTransactionTotalsCents([tx('entrada', 8, 'REND PAGO APLIC AUT MAIS')]);
    expect(r.totalInCents).toBe(8);
    expect(r.investedCents).toBe(0);
  });

  it('saída na categoria Investimento é aporte', () => {
    const r = calculateTransactionTotalsCents([tx('saida', 20000, 'Corretora', 'Investimento')]);
    expect(r.totalOutCents).toBe(0);
    expect(r.investedCents).toBe(20000);
  });
});
