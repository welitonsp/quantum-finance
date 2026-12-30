import Decimal from 'decimal.js';
import type { Centavos } from '../shared/types/money';
import { useDebtsSupabase } from './supabase/useDebtsSupabase';

// ─── Public Types ─────────────────────────────────────────────────────────────

export type DebtCategory =
  | 'emprestimo'
  | 'financiamento'
  | 'cartao'
  | 'cheque_especial'
  | 'outro';

/** 'price' = parcela fixa; 'sac' = a parte que abate a dívida é fixa e a parcela diminui. */
export type DebtAmortization = 'price' | 'sac';

export interface Debt {
  id: string;
  uid: string;
  name: string;
  creditor: string;
  totalCents: Centavos;
  remainingCents: Centavos;
  interestRate: number;        // monthly rate, e.g. 0.0185 = 1.85% a.m.
  installments: number;        // total installments
  paidInstallments: number;
  dueDayOfMonth: number;       // day payment is due (1–31)
  startDate: string;           // YYYY-MM-DD
  category: DebtCategory;
  active: boolean;
  /** Ausente = 'price' (dívidas antigas). */
  amortization?: DebtAmortization;
  /** Seguro e taxas cobrados junto da parcela, que não abatem a dívida. */
  monthlyFeeCents?: Centavos;
  /** Valor combinado por mês, em dívida sem juros. O número de parcelas sai do saldo. */
  fixedPaymentCents?: Centavos | null;
  createdAt: string;
  updatedAt: string;
}

export type DebtCreateDTO = Omit<Debt, 'id' | 'uid' | 'createdAt' | 'updatedAt'>;
export type DebtUpdateDTO = Partial<Omit<Debt, 'id' | 'uid' | 'createdAt'>>;

export interface UseDebtsReturn {
  debts:       Debt[];
  loading:     boolean;
  error:       Error | null;
  readyForEstimates?: boolean;
  addDebt:     (data: DebtCreateDTO) => Promise<string>;
  updateDebt:  (id: string, data: DebtUpdateDTO) => Promise<void>;
  deleteDebt:  (id: string) => Promise<void>;
}

// ─── Pure helpers ─────────────────────────────────────────────────────────────

// ─── Hook ─────────────────────────────────────────────────────────────────────

export const useDebts: (uid: string) => UseDebtsReturn =
  useDebtsSupabase;

// ─── Finance helpers (Decimal.js — no float math) ────────────────────────────

/**
 * Compute monthly installment value (PMT formula) using Decimal.js.
 * Returns value in cents as integer.
 *
 * PMT = PV * r / (1 - (1+r)^-n)
 * where PV = remainingCents, r = interestRate, n = remainingInstallments
 */
export function calcMonthlyPaymentCents(
  remainingCents: Centavos,
  interestRate: number,
  remainingInstallments: number,
): Centavos {
  if (remainingInstallments <= 0) return 0 as Centavos;
  if (remainingCents <= 0) return 0 as Centavos;

  const pv = new Decimal(remainingCents);
  const r  = new Decimal(interestRate.toString());

  // if rate is effectively 0, simple division
  if (r.isZero()) {
    return pv.dividedBy(remainingInstallments)
      .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
      .toNumber() as Centavos;
  }

  const onePlusR = r.plus(1);
  // (1+r)^-n = 1 / (1+r)^n
  const factor = new Decimal(1).dividedBy(onePlusR.pow(remainingInstallments));
  const denom  = new Decimal(1).minus(factor);
  const pmt    = pv.times(r).dividedBy(denom);

  return pmt.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber() as Centavos;
}

export interface DebtInstallment {
  /** O que o banco cobra no mês: amortização + juros + taxas. */
  totalCents: Centavos;
  /** A parte que abate o saldo devedor. */
  principalCents: Centavos;
  interestCents: Centavos;
  feeCents: Centavos;
}

export type DebtInstallmentTerms = Pick<Debt, 'remainingCents' | 'interestRate' | 'installments' | 'paidInstallments' | 'amortization' | 'monthlyFeeCents' | 'fixedPaymentCents'>;

const roundCents = (value: Decimal): number => value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();

/** Parcelas que faltam numa dívida de valor fixo: a última leva o que sobrar. Igual a debt_fixed_installments no banco. */
export const fixedInstallmentsLeft = (remainingCents: number, fixedPaymentCents: number): number =>
  new Decimal(remainingCents).dividedBy(fixedPaymentCents).ceil().toNumber();

/**
 * Próxima parcela da dívida, separada em amortização, juros e taxas.
 * No SAC a amortização é o saldo dividido pelas parcelas que faltam; por isso a
 * parcela cai todo mês. Mesma conta de debt_installment_cents no banco.
 */
export function debtInstallment(debt: DebtInstallmentTerms): DebtInstallment {
  const left = debt.installments - debt.paidInstallments;
  if (left <= 0 || debt.remainingCents <= 0) {
    const zero = 0 as Centavos;
    return { totalCents: zero, principalCents: zero, interestCents: zero, feeCents: zero };
  }
  const feeCents = debt.monthlyFeeCents ?? (0 as Centavos);
  if (debt.fixedPaymentCents) {
    const principalCents = Math.min(debt.fixedPaymentCents, debt.remainingCents) as Centavos;
    return { totalCents: (principalCents + feeCents) as Centavos, principalCents, interestCents: 0 as Centavos, feeCents };
  }
  const interestCents = roundCents(new Decimal(debt.remainingCents).times(debt.interestRate.toString())) as Centavos;
  if (debt.amortization === 'sac') {
    const principalCents = roundCents(new Decimal(debt.remainingCents).dividedBy(left)) as Centavos;
    return { totalCents: (principalCents + interestCents + feeCents) as Centavos, principalCents, interestCents, feeCents };
  }
  const paymentCents = calcMonthlyPaymentCents(debt.remainingCents, debt.interestRate, left);
  const principalCents = (debt.remainingCents - calcRemainingAfterPaymentCents(debt.remainingCents, debt.interestRate, left)) as Centavos;
  return { totalCents: (paymentCents + feeCents) as Centavos, principalCents, interestCents, feeCents };
}

/** Folga para reconhecer um pagamento como a parcela inteira: 5%, no mínimo R$ 1. */
export const installmentTolerance = (expectedCents: number): number =>
  Math.max(100, roundCents(new Decimal(expectedCents).times('0.05')));

/**
 * Saldo devedor depois de pagar UMA parcela (Tabela Price).
 *
 * A parcela paga juros do mês e amortiza o resto:
 *   novoSaldo = saldo + juros(saldo × r) − parcela
 * Abater a parcela inteira do saldo (sem os juros) fazia as parcelas
 * seguintes encolherem e a dívida "acabar" antes da hora.
 * Na última parcela o saldo zera (resíduo de arredondamento incluído).
 */
export function calcRemainingAfterPaymentCents(
  remainingCents: Centavos,
  interestRate: number,
  remainingInstallments: number,
): Centavos {
  if (remainingInstallments <= 1 || remainingCents <= 0) return 0 as Centavos;
  const payment  = calcMonthlyPaymentCents(remainingCents, interestRate, remainingInstallments);
  const interest = new Decimal(remainingCents)
    .times(new Decimal(interestRate.toString()))
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP)
    .toNumber();
  return Math.max(0, remainingCents + interest - payment) as Centavos;
}

/**
 * Próximo vencimento estimado pelo dia cadastrado. Mantém o fallback legado
 * para o dia 28 apenas nos meses em que a data informada não existe.
 */
export function nextDueDateStr(dueDayOfMonth: number, today = new Date()): string {
  const dayInMonth = (year: number, month: number): number => {
    const lastDay = new Date(year, month + 1, 0).getDate();
    return dueDayOfMonth <= lastDay ? dueDayOfMonth : 28;
  };
  const year = today.getFullYear();
  const month = today.getMonth();
  const currentDueDay = dayInMonth(year, month);
  const due = today.getDate() <= currentDueDay
    ? new Date(year, month, currentDueDay)
    : new Date(year, month + 1, dayInMonth(year, month + 1));

  return `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, '0')}-${String(due.getDate()).padStart(2, '0')}`;
}

/** Dias até a próxima data estimada. Não comprova atraso ou quitação. */
export function daysUntilDue(dueDayOfMonth: number): number {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dueDate = new Date(nextDueDateStr(dueDayOfMonth, today) + 'T00:00:00');
  return Math.round((dueDate.getTime() - today.getTime()) / 86_400_000);
}
