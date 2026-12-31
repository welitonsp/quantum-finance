/**
 * Empréstimo de banco a partir do que a pessoa tem em mãos: valor da parcela,
 * quantas são e quantas já pagou. O saldo do banco é opcional; quando vem, os
 * juros saem dele. Puro, centavos inteiros.
 */
import Decimal from 'decimal.js';
import type { Centavos } from '../../shared/types/money';

/** Acima disso o saldo informado não combina com a parcela: melhor conferir do que gravar. */
const MAX_MONTHLY_RATE = new Decimal('0.25');

export interface BankLoanInput {
  installmentCents: Centavos;
  installments: number;
  paidInstallments: number;
  /** Saldo devedor informado pelo banco (valor para quitar hoje). */
  balanceCents?: Centavos | null;
}

export interface BankLoanTerms {
  totalCents: Centavos;
  remainingCents: Centavos;
  /** Taxa mensal em fração, com 6 casas como no banco de dados. 0 = saldo já traz os juros embutidos. */
  interestRate: number;
}

/** O que ainda será pago: parcelas que faltam × valor da parcela. */
export const leftToPayCents = (loan: Pick<BankLoanInput, 'installmentCents' | 'installments' | 'paidInstallments'>): Centavos =>
  (loan.installmentCents * (loan.installments - loan.paidInstallments)) as Centavos;

/** Valor presente de `left` parcelas à taxa `rate` (tabela Price). */
function presentValue(installmentCents: number, left: number, rate: Decimal): Decimal {
  return new Decimal(1).minus(new Decimal(1).plus(rate).pow(-left)).div(rate).times(installmentCents);
}

/** Taxa mensal que faz o saldo virar as parcelas que faltam; nula se o saldo não combina com elas. */
export function impliedMonthlyRate(balanceCents: number, installmentCents: number, left: number): number | null {
  if (!(balanceCents > 0) || !(installmentCents > 0) || left <= 0 || balanceCents > installmentCents * left) return null;
  if (balanceCents === installmentCents * left) return 0;
  if (presentValue(installmentCents, left, MAX_MONTHLY_RATE).greaterThan(balanceCents)) return null;
  let low = new Decimal(0); let high = MAX_MONTHLY_RATE;
  // 30 metades de 0,25 passam das 6 casas gravadas.
  for (let i = 0; i < 30; i++) {
    const middle = low.plus(high).div(2);
    if (presentValue(installmentCents, left, middle).greaterThan(balanceCents)) low = middle; else high = middle;
  }
  return high.toDecimalPlaces(6, Decimal.ROUND_HALF_UP).toNumber();
}

/** Valores para gravar em Dívidas, ou nulo quando o saldo não combina com a parcela. */
export function bankLoanTerms(input: BankLoanInput): BankLoanTerms | null {
  const left = input.installments - input.paidInstallments;
  if (!(input.installmentCents > 0) || left <= 0) return null;
  const totalCents = (input.installmentCents * input.installments) as Centavos;
  if (!Number.isSafeInteger(totalCents)) return null;
  if (input.balanceCents === undefined || input.balanceCents === null) {
    return { totalCents, remainingCents: leftToPayCents(input), interestRate: 0 };
  }
  const interestRate = impliedMonthlyRate(input.balanceCents, input.installmentCents, left);
  return interestRate === null ? null : { totalCents, remainingCents: input.balanceCents, interestRate };
}
