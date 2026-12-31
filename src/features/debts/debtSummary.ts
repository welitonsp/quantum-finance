import { debtInstallment } from '../../lib/debtMath';
import type { Debt } from '../../hooks/useDebts';
import type { Centavos } from '../../shared/types/money';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';

export interface DebtSummary {
  active: Debt[];
  settled: Debt[];
  remainingCents: Centavos;
  /** Soma das próximas parcelas das dívidas ativas. */
  monthlyCents: Centavos;
  /** Quanto de monthlyCents já vem descontado do salário. */
  payrollCents: Centavos;
}

/** Separa ativas e quitadas; os totais contam só as ativas. */
export function summarizeDebts(debts: readonly Debt[]): DebtSummary {
  const active = debts.filter(d => d.active);
  let remaining = 0;
  let monthly = 0;
  let payroll = 0;
  for (const debt of active) {
    const { totalCents } = debtInstallment(debt);
    remaining += debt.remainingCents;
    monthly += totalCents;
    if (isPayrollLoanDebt(debt)) payroll += totalCents;
  }
  return {
    active,
    settled: debts.filter(d => !d.active),
    remainingCents: remaining as Centavos,
    monthlyCents: monthly as Centavos,
    payrollCents: payroll as Centavos,
  };
}

/** Quitada pelas parcelas ou pelo saldo (um abatimento pode zerar o saldo antes da última parcela). */
export const isDebtPaid = (debt: Pick<Debt, 'installments' | 'paidInstallments' | 'remainingCents'>): boolean =>
  debt.paidInstallments >= debt.installments || debt.remainingCents <= 0;
