// Dívidas: ligar um lançamento do extrato a uma dívida, escolhido pela pessoa em
// Dívidas ou ao categorizar em Movimentações. A conta do abate é a mesma da
// sugestão automática (importPaymentPlan); aqui nada é gravado sem um toque.
import type { Debt } from '../../hooks/useDebts';
import { getSupabase } from '../../shared/api/supabase/client';
import { fixedInstallmentsLeft } from '../../lib/debtMath';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, type Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isExpenseTx, isInvoicePayment } from '../../utils/transactionUtils';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { usedTransactionIds, type PaymentCandidate } from '../statementMatch/statementSearch';
import { debtRegisteredOn, importPaymentPlan } from './debtPaymentMatch';
import { DebtPaymentError, paidOnLabel, registerDebtPayment, type DebtPaymentResult, type RegisterDebtPaymentInput } from './debtPayments';

export type LinkablePayment = Pick<PaymentCandidate, 'id' | 'date' | 'valueCents'>;

/** Dívidas que um lançamento pode abater. O consignado sai no contracheque, nunca do extrato. */
export const linkableDebts = (debts: readonly Debt[]): Debt[] =>
  debts.filter(d => d.active && d.remainingCents > 0 && !isPayrollLoanDebt(d));

/**
 * O lançamento como pagamento de dívida, ou null quando não pode ser: entrada,
 * compra no cartão, pagamento de fatura e parte de um lançamento dividido.
 */
export function asDebtPayment(tx: Transaction): LinkablePayment | null {
  if (!tx.id || tx.isDeleted || !isExpenseTx(tx) || isInvoicePayment(tx) || tx.cardId || tx.installmentGroupId || tx.splitGroupId) return null;
  const date = (tx.date ?? '').slice(0, 10);
  const valueCents = getTransactionAbsCentavos(tx);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) && valueCents > 0 ? { id: tx.id, date, valueCents } : null;
}

/** Por que este pagamento não abate a dívida; null quando abate. */
export function linkBlocker(debt: Debt, payment: Omit<LinkablePayment, 'id'>): string | null {
  const since = debtRegisteredOn(debt);
  if (payment.date > todayLocalISO()) return 'A data deste lançamento ainda não chegou.';
  if (payment.date < since) return `Este pagamento é de antes do cadastro da dívida, em ${paidOnLabel(since)}: o saldo informado já desconta ele.`;
  if (importPaymentPlan(payment.valueCents, debt).needsManual) {
    return 'É menos que a parcela de uma dívida com juros. Em Dívidas, use Abater pagamento e informe quanto foi para o saldo.';
  }
  return null;
}

/** O que muda na dívida com este pagamento, para mostrar antes de confirmar. */
export function linkEffect(debt: Debt, valueCents: Centavos): string {
  const { abatedCents, countsInstallment } = importPaymentPlan(valueCents, debt);
  const rest = abatedCents < valueCents && debt.interestRate > 0 ? ' O resto são juros e taxas.' : '';
  return `Abate ${formatBRL(abatedCents)} do saldo de ${formatBRL(debt.remainingCents)}${countsInstallment ? ' e conta como parcela paga' : ', sem contar parcela'}.${rest}`;
}

/** O que gravar para um lançamento do extrato: só a parte que amortiza sai do saldo. */
export function transactionPayment(debt: Debt, payment: LinkablePayment): RegisterDebtPaymentInput {
  const { abatedCents, countsInstallment } = importPaymentPlan(payment.valueCents, debt);
  return {
    debtId: debt.id,
    amountCents: abatedCents,
    countsInstallment,
    paidOn: payment.date,
    source: 'extrato',
    transactionId: payment.id,
    note: abatedCents === payment.valueCents ? '' : `Parcela paga de ${formatBRL(payment.valueCents)}; abate só a parte que amortiza`,
  };
}

/** A dívida depois do pagamento, com o que o banco devolveu: o próximo abate parte daqui. */
function afterPayment(debt: Debt, result: DebtPaymentResult): Debt {
  return {
    ...debt,
    remainingCents: result.remainingCents,
    paidInstallments: result.paidInstallments,
    active: result.active,
    installments: debt.fixedPaymentCents
      ? result.paidInstallments + fixedInstallmentsLeft(result.remainingCents, debt.fixedPaymentCents)
      : debt.installments,
  };
}

export interface LinkOutcome {
  /** Pagamentos gravados, na ordem em que entraram (para desfazer). */
  paymentIds: string[];
  abatedCents: Centavos;
  /** Ficaram de fora: já pagavam outra coisa, são de antes do cadastro ou a dívida acabou. */
  skipped: number;
  settled: boolean;
  /** Parou no meio por este motivo. */
  error: string | null;
}

/** Abate a dívida com os lançamentos escolhidos, do mais antigo para o mais novo (os juros seguem a ordem dos meses). */
export async function linkPaymentsToDebt(uid: string, debt: Debt, payments: readonly LinkablePayment[]): Promise<LinkOutcome> {
  const outcome: LinkOutcome = { paymentIds: [], abatedCents: 0 as Centavos, skipped: 0, settled: false, error: null };
  let current = debt;
  try {
    const used = await usedTransactionIds(payments.map(p => p.id));
    for (const payment of [...payments].sort((a, b) => a.date.localeCompare(b.date))) {
      if (used.has(payment.id) || !current.active || current.remainingCents <= 0 || linkBlocker(current, payment)) { outcome.skipped += 1; continue; }
      const result = await registerDebtPayment(uid, transactionPayment(current, payment));
      outcome.paymentIds.push(result.paymentId);
      outcome.abatedCents = (outcome.abatedCents + result.appliedCents) as Centavos;
      current = afterPayment(current, result);
    }
  } catch (err) {
    outcome.error = err instanceof DebtPaymentError ? err.message : 'Não foi possível abater a dívida agora.';
  }
  outcome.settled = !current.active;
  return outcome;
}

/** O que este lançamento já paga: o id da dívida, 'conta' (Contas a pagar) ou null. */
export async function currentLink(transactionId: string): Promise<{ debtId: string } | 'conta' | null> {
  const db = getSupabase();
  const [debt, bill] = await Promise.all([
    db.from('debt_payments').select('debt_id').eq('transaction_id', transactionId).is('undone_at', null).limit(1),
    db.from('recurring_execution_links').select('origin_transaction_id').eq('origin_transaction_id', transactionId).limit(1),
  ]);
  const error = debt.error ?? bill.error;
  if (error) {
    logSanitizedFirebaseError('debt_load', error);
    throw new Error('Não foi possível conferir o lançamento.');
  }
  const debtId = ((debt.data ?? []) as { debt_id: string }[])[0]?.debt_id;
  if (debtId) return { debtId };
  return (bill.data ?? []).length > 0 ? 'conta' : null;
}
