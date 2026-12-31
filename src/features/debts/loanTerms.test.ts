import { describe, expect, it } from 'vitest';
import { debtInstallment } from '../../hooks/useDebts';
import type { Centavos } from '../../shared/types/money';
import { bankLoanTerms, impliedMonthlyRate } from './loanTerms';

// Dados fictícios.
const c = (n: number) => n as Centavos;

describe('empréstimo de banco pela parcela', () => {
  it('sem saldo do banco, falta a soma das parcelas que restam, sem juros', () => {
    expect(bankLoanTerms({ installmentCents: c(50_000), installments: 48, paidInstallments: 6 }))
      .toEqual({ totalCents: 2_400_000, remainingCents: 2_100_000, interestRate: 0 });
  });

  it('com saldo do banco, a taxa encontrada devolve a mesma parcela', () => {
    for (const [installment, left, balance] of [[50_000, 42, 1_600_000], [133_333, 19, 2_200_000], [12_345, 1, 12_000], [90_000, 96, 4_500_000]] as const) {
      const terms = bankLoanTerms({ installmentCents: c(installment), installments: left + 5, paidInstallments: 5, balanceCents: c(balance) })!;
      expect(terms.remainingCents).toBe(balance);
      expect(terms.interestRate).toBeGreaterThan(0);
      const shown = debtInstallment({ ...terms, installments: left + 5, paidInstallments: 5 }).totalCents;
      expect(Math.abs(shown - installment)).toBeLessThanOrEqual(100);
    }
  });

  it('taxa conhecida: 12 parcelas a 2% ao mês', () => {
    expect(impliedMonthlyRate(105_753, 10_000, 12)).toBeCloseTo(0.02, 4);
  });

  it('saldo que não combina com a parcela não vira cadastro', () => {
    const base = { installmentCents: c(50_000), installments: 48, paidInstallments: 6 };
    expect(bankLoanTerms({ ...base, balanceCents: c(2_100_001) })).toBeNull(); // maior que tudo o que falta pagar
    expect(bankLoanTerms({ ...base, balanceCents: c(16_000) })).toBeNull();    // faltaram zeros
    expect(bankLoanTerms({ ...base, balanceCents: c(0) })).toBeNull();
    expect(bankLoanTerms({ ...base, paidInstallments: 48 })).toBeNull();
    expect(bankLoanTerms({ ...base, balanceCents: c(2_100_000) })?.interestRate).toBe(0);
  });
});
