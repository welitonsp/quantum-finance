import Decimal from 'decimal.js';
import type { Transaction } from '../../shared/types/transaction';
import { budgetSpentCents, isCardRefund, isIncome, isInvestmentMovement } from '../../utils/transactionUtils';

export function ownership(payment: number, running: number, tax: number, insurance: number,
  maintenance: number, interest: number, loss: number, km: number) {
  if (interest > payment) return null;
  const annual = tax + insurance + maintenance;
  const cash = running + payment + Math.ceil(annual / 12);
  // A parte da parcela que amortiza o principal não é custo econômico.
  const cost = running + interest + Math.ceil((annual + loss) / 12);
  return { cash, cost, perKm: km > 0 ? Math.round(cost / km) : null };
}

// Valores reais, depósitos e retiradas no fim do mês. Sem saldo residual.
export function retirement(target: number, pension: number, saved: number, years: number, duration: number, rate: number) {
  const gap = Math.max(0, target - pension);
  const growth = new Decimal(rate).div(100).plus(1);
  const monthly = growth.pow(new Decimal(1).div(12)).minus(1);
  const factor = (n: number) => rate === 0 ? new Decimal(n * 12) : growth.pow(n).minus(1).div(monthly);
  const capital = factor(duration).mul(gap).div(growth.pow(duration)).ceil();
  const missing = Decimal.max(0, capital.minus(growth.pow(years).mul(saved)));
  return { gap, capital: capital.toNumber(), deposit: missing.div(factor(years)).ceil().toNumber() };
}

export function taggedFlow(transactions: Transaction[], period: string, today: string) {
  let income = 0, costs = 0, benefits = 0, ambiguous = 0;
  for (const tx of transactions) {
    if (tx.isDeleted || !tx.date.startsWith(period + '-') || tx.date > today || tx.paidInvoiceMonth
      || tx.type === 'transferencia' || isInvestmentMovement(tx)) continue;
    const mei = tx.tags?.includes('mei');
    const benefit = tx.tags?.some(t => t === 'beneficio' || t === 'benefício');
    if (!mei && !benefit) continue;
    if ((mei && benefit) || tx.value_cents === undefined) { ambiguous++; continue; }
    if (isIncome(tx.type) && !isCardRefund(tx)) {
      if (mei) income += Math.abs(tx.value_cents);
      else benefits += Math.abs(tx.value_cents);
    } else if (mei) costs += budgetSpentCents(tx);
  }
  return { income, costs, benefits, ambiguous };
}
