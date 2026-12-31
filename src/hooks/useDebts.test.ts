import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  calcMonthlyPaymentCents, calcRemainingAfterPaymentCents, debtInstallment, fixedInstallmentsLeft, nextDueDateStr, daysUntilDue,
} from './useDebts';
import type { Centavos } from '../shared/types/money';

describe('calcMonthlyPaymentCents', () => {
  it('retorna 0 quando não há parcelas restantes ou saldo', () => {
    expect(calcMonthlyPaymentCents(100000 as Centavos, 0.02, 0)).toBe(0);
    expect(calcMonthlyPaymentCents(0 as Centavos, 0.02, 12)).toBe(0);
  });

  it('taxa zero → divisão simples arredondada', () => {
    expect(calcMonthlyPaymentCents(100000 as Centavos, 0, 10)).toBe(10000);
  });

  it('taxa positiva → PMT maior que a divisão simples', () => {
    const pmt = calcMonthlyPaymentCents(100000 as Centavos, 0.02, 12);
    expect(pmt).toBeGreaterThan(Math.round(100000 / 12));
    expect(pmt).toBeLessThan(100000);
    expect(Number.isInteger(pmt)).toBe(true);
  });
});

describe('debtInstallment', () => {
  const base = { remainingCents: 12_000_000 as Centavos, interestRate: 0.005, installments: 200, paidInstallments: 80, monthlyFeeCents: 1_500 as Centavos };

  it('SAC: amortização fixa mais juros do saldo mais taxas, e a parcela cai no mês seguinte', () => {
    expect(debtInstallment({ ...base, amortization: 'sac' }))
      .toEqual({ totalCents: 161_500, principalCents: 100_000, interestCents: 60_000, feeCents: 1_500 });
    expect(debtInstallment({ ...base, amortization: 'sac', remainingCents: 11_900_000 as Centavos, paidInstallments: 81 }).totalCents).toBe(161_000);
  });

  it('SAC quita exatamente na última parcela, sem resíduo', () => {
    let remainingCents = 1_000_001 as Centavos;
    for (let paidInstallments = 0; paidInstallments < 7; paidInstallments++) {
      remainingCents = (remainingCents - debtInstallment({ ...base, amortization: 'sac', installments: 7, paidInstallments, remainingCents }).principalCents) as Centavos;
    }
    expect(remainingCents).toBe(0);
  });

  it('sem sistema informado continua Price, com as mesmas contas de antes', () => {
    const { totalCents, principalCents } = debtInstallment({ remainingCents: 1_000_000 as Centavos, interestRate: 0.05, installments: 12, paidInstallments: 0 });
    expect([totalCents, principalCents]).toEqual([112_825, 62_825]);
    expect(debtInstallment({ ...base, paidInstallments: 200 }).totalCents).toBe(0);
  });
});

describe('valor combinado, sem juros', () => {
  const loan = { interestRate: 0, installments: 45, paidInstallments: 28, fixedPaymentCents: 25_000 as Centavos };
  it('a parcela é o valor combinado e a última leva o que sobrar', () => {
    expect(debtInstallment({ ...loan, remainingCents: 420_000 as Centavos }).totalCents).toBe(25_000);
    expect(debtInstallment({ ...loan, paidInstallments: 44, remainingCents: 20_000 as Centavos }).totalCents).toBe(20_000);
    expect([fixedInstallmentsLeft(420_000, 25_000), fixedInstallmentsLeft(400_000, 25_000), fixedInstallmentsLeft(1, 25_000)]).toEqual([17, 16, 1]);
  });
});

describe('calcRemainingAfterPaymentCents (Tabela Price)', () => {
  const c = (n: number) => n as Centavos;

  it('a 1ª parcela paga os juros do mês e só amortiza o resto', () => {
    // R$ 10.000 a 5% a.m. em 12x: parcela R$ 1.128,25; juros R$ 500
    expect(calcMonthlyPaymentCents(c(1_000_000), 0.05, 12)).toBe(112_825);
    expect(calcRemainingAfterPaymentCents(c(1_000_000), 0.05, 12)).toBe(937_175);
  });

  it('a parcela fica constante e a dívida zera exatamente na última', () => {
    let saldo = c(1_000_000);
    const parcelas: number[] = [];
    for (let restantes = 12; restantes >= 1; restantes--) {
      parcelas.push(calcMonthlyPaymentCents(saldo, 0.05, restantes));
      saldo = calcRemainingAfterPaymentCents(saldo, 0.05, restantes);
    }
    expect(saldo).toBe(0);
    for (const p of parcelas) expect(Math.abs(p - 112_825)).toBeLessThanOrEqual(1);
  });

  it('sem juros, abate a parcela simples', () => {
    expect(calcRemainingAfterPaymentCents(c(120_000), 0, 12)).toBe(110_000);
  });

  it('última parcela ou saldo zero → 0', () => {
    expect(calcRemainingAfterPaymentCents(c(5_000), 0.05, 1)).toBe(0);
    expect(calcRemainingAfterPaymentCents(c(0), 0.05, 5)).toBe(0);
  });
});

describe('nextDueDateStr / daysUntilDue', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-15T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('dia ainda não passou → vencimento neste mês', () => {
    expect(nextDueDateStr(20)).toBe('2026-06-20');
    expect(daysUntilDue(20)).toBe(5);
  });

  it('dia já passou → vencimento no mês seguinte', () => {
    expect(nextDueDateStr(10)).toBe('2026-07-10');
  });

  it('usa o fallback legado dia 28 quando o dia cadastrado não existe no mês', () => {
    expect(nextDueDateStr(31)).toBe('2026-06-28');
  });

  it.each([
    [new Date(2026, 11, 29, 12), 31, '2026-12-31', 2],
    [new Date(2026, 11, 31, 12), 31, '2026-12-31', 0],
    [new Date(2026, 11, 31, 12), 30, '2027-01-30', 30],
    [new Date(2028, 1, 28, 12), 29, '2028-02-29', 1],
    [new Date(2026, 1, 27, 12), 31, '2026-02-28', 1],
    [new Date(2028, 1, 29, 12), 31, '2028-03-31', 31],
  ])('preserva o dia cadastrado onde existe (%s, dia %i)', (ref, day, due, days) => {
    vi.setSystemTime(ref);
    expect(nextDueDateStr(day)).toBe(due);
    expect(daysUntilDue(day)).toBe(days);
  });

  it('vira o ano em dezembro', () => {
    vi.setSystemTime(new Date('2026-12-20T12:00:00Z'));
    expect(nextDueDateStr(10)).toBe('2027-01-10');
  });
});
