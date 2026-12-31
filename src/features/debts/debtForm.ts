/**
 * Cadastro de dívida: o que a pessoa digita, a conferência e o que vai para o banco.
 * Puro, centavos inteiros. A tela é AddDebtModal.
 */
import { fixedInstallmentsLeft } from '../../lib/debtMath';
import type { DebtAmortization, DebtCategory, DebtCreateDTO } from '../../hooks/useDebts';
import { toCentavos, type Centavos } from '../../shared/types/money';
import { loanDebtName } from '../remuneracao/payrollLoans';
import { bankLoanTerms, leftToPayCents, type BankLoanTerms } from './loanTerms';

/** Limites do banco: nome/credor até 80 caracteres; taxa (fração) < 1 com 6 casas. */
export const MAX_TEXT = 80;
// Acima de 99,9999% o arredondamento chega a 1,000000 e o banco recusa.
const MAX_RATE_PERCENT = 99.9999;
const MAX_INSTALLMENTS = 600;

/** 'banco' = a pessoa sabe a parcela; 'fixo' = combinado entre pessoas, sem juros. */
export type DebtShape = DebtAmortization | 'fixo' | 'banco';

export interface DebtForm {
  name: string;
  creditor: string;
  /** Valores em reais, como digitados. */
  total: string;
  paid: string;
  /** Saldo devedor de hoje (SAC): o saldo tem correção, então total menos o já pago não serve. */
  balance: string;
  /** Valor da parcela, como está no contrato ou no contracheque. */
  installment: string;
  /** Saldo para quitar no banco (opcional). */
  bankBalance: string;
  /** Valor combinado por mês, sem juros. */
  fixedPayment: string;
  /** Seguro e taxas por mês (opcional). */
  fee: string;
  /** Taxa mensal em %, ex.: "1,85". */
  interestRate: string;
  installments: string;
  paidInstallments: string;
  dueDay: string;
  startDate: string;
  category: DebtCategory;
  shape: DebtShape;
  payroll: boolean;
  /** Código do desconto no contracheque. */
  rubric: string;
}

export type DebtFormErrors = Partial<Record<keyof DebtForm, string | undefined>>;

export const emptyDebtForm = (startDate: string): DebtForm => ({
  name: '', creditor: '', total: '', paid: '', balance: '', installment: '', bankBalance: '', fixedPayment: '', fee: '',
  interestRate: '', installments: '', paidInstallments: '', dueDay: '', startDate,
  category: 'emprestimo', shape: 'banco', payroll: false, rubric: '',
});

/** Texto → centavos; nulo quando não é um valor. */
function cents(text: string): Centavos | null {
  try {
    return toCentavos(text);
  } catch {
    return null;
  }
}

/** Texto → número inteiro; nulo quando não é ("1,5", "", "-2"). */
function whole(text: string): number | null {
  return /^\d+$/.test(text.trim()) ? Number(text) : null;
}

const isBlank = (text: string) => text.trim() === '';
const optionalCents = (text: string) => (isBlank(text) ? 0 as Centavos : cents(text));
const optionalWhole = (text: string) => (isBlank(text) ? 0 : whole(text));
const ratePercent = (text: string) => Number(text.trim().replace(',', '.'));

export const isPayrollForm = (form: DebtForm): boolean => form.shape === 'banco' && form.payroll;

export interface FixedPlan { paymentCents: Centavos; left: number; lastCents: Centavos }

/** Valor combinado: parcelas que faltam e valor da última. Nulo enquanto falta algum valor. */
export function fixedPlan(form: Pick<DebtForm, 'total' | 'paid' | 'fixedPayment'>): FixedPlan | null {
  const total = cents(form.total);
  const paid = optionalCents(form.paid);
  const paymentCents = cents(form.fixedPayment);
  if (total === null || paid === null || paymentCents === null) return null;
  const balance = total - paid;
  if (balance <= 0 || paymentCents <= 0) return null;
  const left = fixedInstallmentsLeft(balance, paymentCents);
  return { paymentCents, left, lastCents: (balance - paymentCents * (left - 1)) as Centavos };
}

export type BankPlan = BankLoanTerms & { left: number; leftToPayCents: Centavos };

/** Empréstimo de banco: o que a pessoa sabe é a parcela, quantas são e quantas pagou. */
export function bankPlan(form: Pick<DebtForm, 'installment' | 'installments' | 'paidInstallments' | 'bankBalance'>): BankPlan | null {
  const installmentCents = cents(form.installment);
  const installments = whole(form.installments);
  const paidInstallments = optionalWhole(form.paidInstallments);
  const balanceCents = isBlank(form.bankBalance) ? undefined : cents(form.bankBalance);
  if (installmentCents === null || installments === null || paidInstallments === null || balanceCents === null) return null;
  if (installmentCents <= 0 || installments > MAX_INSTALLMENTS || paidInstallments >= installments) return null;
  const loan = { installmentCents, installments, paidInstallments };
  const terms = bankLoanTerms({ ...loan, balanceCents: balanceCents ?? null });
  return terms && { ...terms, left: installments - paidInstallments, leftToPayCents: leftToPayCents(loan) };
}

function textError(text: string, label: string): string | undefined {
  if (isBlank(text)) return `${label} obrigatório`;
  return text.trim().length > MAX_TEXT ? `${label} com até ${MAX_TEXT} caracteres` : undefined;
}

function feeError(text: string): string | undefined {
  const fee = optionalCents(text);
  if (fee === null) return 'Valor inválido';
  return fee < 0 ? 'Valor não pode ser negativo' : undefined;
}

function rateError(text: string): string | undefined {
  // Em branco não vira 0% sozinho: uma dívida sem juros precisa ser dita (0).
  if (isBlank(text)) return 'Informe a taxa (use 0 se não houver juros)';
  const rate = ratePercent(text);
  return Number.isNaN(rate) || rate < 0 || rate > MAX_RATE_PERCENT ? 'Taxa entre 0 e 99,99% ao mês' : undefined;
}

function installmentsError(text: string): string | undefined {
  const count = whole(text);
  return count === null || count < 1 || count > MAX_INSTALLMENTS ? `Número de parcelas entre 1 e ${MAX_INSTALLMENTS}` : undefined;
}

function paidInstallmentsError(text: string, installments: number | null): string | undefined {
  const paid = optionalWhole(text);
  if (paid === null) return 'Número inválido';
  return !isBlank(text) && installments && paid >= installments ? 'Deve ser menor que o nº de parcelas' : undefined;
}

function totalError(total: Centavos | null): string | undefined {
  if (total === null) return 'Valor inválido';
  return total <= 0 ? 'Valor deve ser positivo' : undefined;
}

function paidError(text: string, total: Centavos): string | undefined {
  const paid = optionalCents(text);
  if (paid === null) return 'Valor inválido';
  if (paid < 0) return 'Valor não pode ser negativo';
  return paid >= total ? 'O já pago deve ser menor que o valor total' : undefined;
}

function balanceError(text: string, total: Centavos): string | undefined {
  const balance = cents(text);
  if (balance === null || balance <= 0) return 'Informe o saldo devedor de hoje';
  return balance > total ? 'O saldo não pode passar do valor total' : undefined;
}

function bankErrors(form: DebtForm): DebtFormErrors {
  const installment = cents(form.installment);
  const errors: DebtFormErrors = {
    installment: installment === null || installment <= 0 ? 'Informe o valor da parcela' : undefined,
    installments: installmentsError(form.installments),
    paidInstallments: paidInstallmentsError(form.paidInstallments, whole(form.installments)),
    rubric: form.payroll && !/^\d{6}$/.test(form.rubric.trim()) ? 'O código tem 6 números' : undefined,
  };
  if (!errors.installment && !errors.installments && !errors.paidInstallments && !bankPlan(form)) {
    errors.bankBalance = 'Esse saldo não combina com as parcelas que faltam. Confira ou deixe em branco';
  }
  return errors;
}

function fixedErrors(form: DebtForm): DebtFormErrors {
  const payment = cents(form.fixedPayment);
  const plan = fixedPlan(form);
  const installments = plan ? plan.left + (optionalWhole(form.paidInstallments) ?? 0) : null;
  return {
    fixedPayment: payment === null || payment <= 0 ? 'Informe o valor combinado por mês'
      : installments !== null && installments > MAX_INSTALLMENTS ? `Com esse valor passariam de ${MAX_INSTALLMENTS} parcelas` : undefined,
    paidInstallments: paidInstallmentsError(form.paidInstallments, installments),
  };
}

function contractErrors(form: DebtForm): DebtFormErrors {
  return {
    fee: feeError(form.fee),
    interestRate: rateError(form.interestRate),
    installments: installmentsError(form.installments),
    paidInstallments: paidInstallmentsError(form.paidInstallments, whole(form.installments)),
  };
}

/** Erros por campo; vazio = pode gravar. */
export function validateDebtForm(form: DebtForm): DebtFormErrors {
  const errors: DebtFormErrors = {
    name: textError(form.name, 'Nome'),
    creditor: textError(form.creditor, 'Credor'),
    ...(form.shape === 'banco' ? bankErrors(form) : form.shape === 'fixo' ? fixedErrors(form) : contractErrors(form)),
    startDate: form.startDate ? undefined : 'Data de início obrigatória',
  };
  if (form.shape !== 'banco') {
    const total = cents(form.total);
    errors.total = totalError(total);
    if (total !== null && !errors.total) {
      if (form.shape === 'sac') errors.balance = balanceError(form.balance, total);
      else errors.paid = paidError(form.paid, total);
    }
  }
  // O consignado sai no pagamento do salário: não tem dia de vencimento.
  if (!isPayrollForm(form)) {
    const day = whole(form.dueDay);
    if (day === null || day < 1 || day > 31) errors.dueDay = 'Dia inválido (1-31)';
  }
  return Object.fromEntries(Object.entries(errors).filter(([, message]) => message !== undefined));
}

/** Saldo, taxa e parcelas conforme o tipo da dívida. */
function debtTerms(form: DebtForm): Pick<DebtCreateDTO,
  'totalCents' | 'remainingCents' | 'interestRate' | 'installments' | 'amortization' | 'monthlyFeeCents' | 'fixedPaymentCents'> {
  const none = 0 as Centavos;
  if (form.shape === 'banco') {
    const loan = bankPlan(form);
    if (!loan) throw new RangeError('Empréstimo incompleto.');
    return {
      totalCents: loan.totalCents, remainingCents: loan.remainingCents, interestRate: loan.interestRate,
      installments: Number(form.installments), amortization: 'price', monthlyFeeCents: none,
    };
  }
  const totalCents = toCentavos(form.total);
  const afterPaid = () => (totalCents - (isBlank(form.paid) ? 0 : toCentavos(form.paid))) as Centavos;
  if (form.shape === 'fixo') {
    const plan = fixedPlan(form);
    if (!plan) throw new RangeError('Valor combinado incompleto.');
    return {
      totalCents, remainingCents: afterPaid(), interestRate: 0, installments: plan.left + Number(form.paidInstallments),
      amortization: 'price', monthlyFeeCents: none, fixedPaymentCents: plan.paymentCents,
    };
  }
  return {
    totalCents,
    remainingCents: form.shape === 'sac' ? toCentavos(form.balance) : afterPaid(),
    interestRate: ratePercent(form.interestRate) / 100,
    installments: Number(form.installments),
    amortization: form.shape,
    monthlyFeeCents: isBlank(form.fee) ? none : toCentavos(form.fee),
  };
}

/** Só com o formulário sem erros (validateDebtForm vazio). */
export function debtFromForm(form: DebtForm): DebtCreateDTO {
  const payroll = isPayrollForm(form);
  const name = form.name.trim();
  return {
    ...debtTerms(form),
    name: payroll ? loanDebtName({ code: form.rubric.trim(), description: name }) : name,
    creditor: form.creditor.trim(),
    paidInstallments: Number(form.paidInstallments),
    dueDayOfMonth: payroll ? 1 : Number(form.dueDay),
    startDate: form.startDate,
    category: payroll ? 'emprestimo' : form.category,
    active: true,
  };
}
