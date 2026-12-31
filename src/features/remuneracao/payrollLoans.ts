/**
 * P15 · R10 — consignados do contracheque em Dívidas (decisão D3, 17/12/2026).
 *
 * - 1º contracheque com o consignado: propõe criar a dívida (category 'emprestimo',
 *   parcelas e parcelas pagas do "x de y"); o saldo do banco é opcional (`loanTerms.ts`).
 *   Se já houver dívida parecida cadastrada à mão, oferece ligar em vez de criar outra.
 * - Mesma rubrica com contrato que começou depois: propõe encerrar o antigo e criar o novo.
 * - Meses seguintes: atualiza só `paidInstallments`, e só para frente.
 * - Consignado que some do contracheque: alerta; nunca dá baixa automática.
 *
 * O vínculo dívida ↔ rubrica é o marcador "(rubrica NNNNNN)" no nome da dívida.
 * Puro: sem I/O. Centavos inteiros.
 */

import Decimal from 'decimal.js';
import type { Centavos } from '../../shared/types/money';

export type PayslipItem = { code: string; description: string; quantity: string | null; cents: Centavos; nature: 'Provento' | 'Desconto' };
export type PayrollLoan = { code: string; description: string; installmentCents: Centavos; paid: number; total: number; ambiguous?: boolean };
export type LoanDebt = {
  id: string; name: string; category: string; active: boolean;
  installments: number; paidInstallments: number; startDate: string;
};

export type LoanPlan =
  | { kind: 'propose'; loan: PayrollLoan; startDate: string; similar?: { debtId: string; name: string } }
  | { kind: 'renewed'; loan: PayrollLoan; startDate: string; debtId: string; paid: number; total: number }
  | { kind: 'finished'; loan: PayrollLoan }
  | { kind: 'update'; loan: PayrollLoan; debtId: string; from: number }
  | { kind: 'current'; loan: PayrollLoan; debtId: string }
  | { kind: 'review'; loan: PayrollLoan; reason: 'rubric_repeated' | 'contract_divergent' | 'multiple_debts' }
  | { kind: 'missing'; debtId: string; name: string; paid: number; total: number };

const X_DE_Y = /^(\d{1,3})\s+de\s+(\d{1,3})$/i;
const MARK = /\(rubrica (\d{6})\)$/;

/** Descontos com quantidade "x de y" (1 ≤ x ≤ y ≤ 600). Mesma rubrica repetida exige conferência; não inferir o contrato. */
export function extractPayrollLoans(items: readonly PayslipItem[]): PayrollLoan[] {
  const byCode = new Map<string, PayrollLoan>();
  for (const item of items) {
    if (item.nature !== 'Desconto' || !item.quantity) continue;
    const m = X_DE_Y.exec(item.quantity.trim());
    if (!m) continue;
    const paid = Number(m[1]); const total = Number(m[2]);
    if (paid < 1 || paid > total || total > 600 || !Number.isSafeInteger(item.cents) || item.cents <= 0) continue;
    const prev = byCode.get(item.code);
    if (prev) {
      byCode.set(item.code, { ...prev, ambiguous: true });
    } else {
      byCode.set(item.code, { code: item.code, description: item.description.trim(), installmentCents: item.cents, paid, total });
    }
  }
  return [...byCode.values()];
}

/** Nome da dívida com o marcador do vínculo (cabe nos 80 caracteres do banco). */
export function loanDebtName(loan: Pick<PayrollLoan, 'code' | 'description'>): string {
  const mark = ` (rubrica ${loan.code})`;
  return `${(loan.description || 'Consignado').slice(0, 80 - mark.length).trim()}${mark}`;
}

/** Banco do consignado, quando a descrição o traz antes do traço ("BANCO X - EMPRESTIMO 02"). */
export function loanCreditor(loan: Pick<PayrollLoan, 'description'>): string {
  const cut = loan.description.indexOf(' - ');
  return cut > 0 ? loan.description.slice(0, cut).trim().slice(0, 80) : '';
}

/** Contracheque antigo não cadastra empréstimo: a contagem dele já ficou para trás. */
export function isRecentPayslip(reference: string, todayISO: string): boolean {
  return shiftMonth(reference, 2) >= `${todayISO.slice(0, 7)}-01`;
}

/** O que pede cadastro: contrato novo ou renovado. */
export const isNewLoan = (plan: LoanPlan): plan is Extract<LoanPlan, { kind: 'propose' | 'renewed' }> =>
  plan.kind === 'propose' || plan.kind === 'renewed';

export function rubricOf(debtName: string): string | null {
  return MARK.exec(debtName)?.[1] ?? null;
}

/** Consignado: a parcela já vem descontada do salário, então nunca é outra saída de caixa. `bills_of` usa a mesma regra. */
export function isPayrollLoanDebt(debt: { name: string; category: string }): boolean {
  return debt.category === 'emprestimo' && rubricOf(debt.name) !== null;
}

/** "YYYY-MM" mais `delta` meses, como "YYYY-MM-01". */
export function shiftMonth(reference: string, delta: number): string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(reference);
  if (!m) throw new RangeError('Competência inválida.');
  const index = Number(m[1]) * 12 + Number(m[2]) - 1 + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}-01`;
}

/** Data (dia 1) da competência em que caiu a parcela `installment` de um consignado que está em `paid` nesta competência. */
export function installmentPaidOn(reference: string, paid: number, installment: number): string {
  return shiftMonth(reference, installment - paid);
}

/**
 * Quanto uma parcela do contracheque abate do saldo devedor.
 * A parcela traz juros, então abater a parcela inteira quitaria a dívida antes da hora.
 * Com juros ao mês informados: parcela − saldo × juros (tabela Price).
 * Sem juros (ou conta que não fecha): saldo dividido pelas parcelas que faltam.
 * A última parcela leva o saldo todo.
 */
export function loanAmortizationCents(args: {
  remainingCents: number; interestRate: number; installmentCents: number; installmentsLeft: number;
}): Centavos {
  const { remainingCents, interestRate, installmentCents, installmentsLeft } = args;
  if (!Number.isSafeInteger(remainingCents) || remainingCents <= 0 || installmentsLeft <= 0) return 0 as Centavos;
  if (installmentsLeft === 1) return remainingCents as Centavos;
  const linear = new Decimal(remainingCents).div(installmentsLeft).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  let principal = 0;
  if (interestRate > 0 && interestRate < 1) {
    const interest = new Decimal(remainingCents).mul(interestRate).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    principal = installmentCents - interest;
  }
  if (!(principal > 0)) principal = linear;
  return Math.min(Math.max(principal, 1), remainingCents) as Centavos;
}

/** "YYYY-MM…" → meses desde o ano 0; null se não for data. */
function monthIndex(date: string): number | null {
  const m = /^(\d{4})-(0[1-9]|1[0-2])/.exec(date);
  return m ? Number(m[1]) * 12 + Number(m[2]) - 1 : null;
}

/** 1ª parcela estimada: competência − (x − 1) meses. */
export function estimatedStartDate(reference: string, paid: number): string {
  return shiftMonth(reference, -(paid - 1));
}

/** Dívida cadastrada à mão, sem rubrica, que parece ser este mesmo contrato. */
function similarDebt(loan: PayrollLoan, startDate: string, debts: readonly LoanDebt[]): { debtId: string; name: string } | null {
  const start = monthIndex(startDate) ?? Number.NaN;
  const found = debts.filter(d => d.active && d.category === 'emprestimo' && !rubricOf(d.name) && d.installments === loan.total
    && (Math.abs(d.paidInstallments - loan.paid) <= 1 || Math.abs((monthIndex(d.startDate) ?? Number.NaN) - start) <= 1));
  return found.length === 1 ? { debtId: found[0]!.id, name: found[0]!.name } : null;
}

/**
 * Compara os consignados do contracheque com as dívidas vinculadas.
 * `reference` é a competência do contracheque ("YYYY-MM").
 */
export function planLoanSync(reference: string, loans: readonly PayrollLoan[], debts: readonly LoanDebt[]): LoanPlan[] {
  const linked = new Map<string, LoanDebt[]>();
  // Quitadas com o mesmo marcador: o contracheque da quitação ainda traz a rubrica
  // e não pode convidar a criar de novo a dívida que acabou de ser quitada.
  const settled = new Map<string, LoanDebt[]>();
  for (const debt of debts) {
    const code = rubricOf(debt.name);
    if (!code || debt.category !== 'emprestimo') continue;
    if (debt.active) linked.set(code, [...(linked.get(code) ?? []), debt]);
    else settled.set(code, [...(settled.get(code) ?? []), debt]);
  }
  const plan: LoanPlan[] = [];
  for (const loan of loans) {
    const active = linked.get(loan.code) ?? [];
    if (loan.ambiguous) {
      plan.push({ kind: 'review', loan, reason: 'rubric_repeated' });
      continue;
    }
    if (active.length > 1) {
      plan.push({ kind: 'review', loan, reason: 'multiple_debts' });
      continue;
    }
    const debt = active[0];
    const expectedStart = monthIndex(estimatedStartDate(reference, loan.paid));
    if (debt && (debt.installments !== loan.total || expectedStart === null
      || !(Math.abs((monthIndex(debt.startDate) ?? Number.NaN) - expectedStart) <= 1))) {
      // Começou depois do contrato cadastrado: renovação ou empréstimo novo na mesma rubrica.
      const registered = monthIndex(debt.startDate);
      if (expectedStart !== null && registered !== null && expectedStart > registered + 1 && loan.paid < loan.total) {
        plan.push({ kind: 'renewed', loan, startDate: estimatedStartDate(reference, loan.paid),
          debtId: debt.id, paid: debt.paidInstallments, total: debt.installments });
        continue;
      }
      plan.push({ kind: 'review', loan, reason: 'contract_divergent' });
      continue;
    }
    if (!debt) {
      // Mesmo prazo e mesmo início (±1 mês): é a dívida quitada, mesmo que o saldo tenha
      // zerado antes da contagem do contracheque. Outro prazo ou outro início: contrato novo.
      const start = monthIndex(estimatedStartDate(reference, loan.paid));
      const done = settled.get(loan.code)?.find(d => d.installments === loan.total
        && start !== null && Math.abs((monthIndex(d.startDate) ?? Number.NaN) - start) <= 1);
      if (done) plan.push({ kind: 'current', loan, debtId: done.id });
      else if (loan.paid === loan.total) plan.push({ kind: 'finished', loan });
      else {
        const startDate = estimatedStartDate(reference, loan.paid);
        const similar = similarDebt(loan, startDate, debts);
        plan.push({ kind: 'propose', loan, startDate, ...(similar ? { similar } : {}) });
      }
    }
    else if (loan.paid > debt.paidInstallments && loan.paid <= debt.installments) {
      plan.push({ kind: 'update', loan, debtId: debt.id, from: debt.paidInstallments });
    } else plan.push({ kind: 'current', loan, debtId: debt.id });
  }
  const present = new Set(loans.map(l => l.code));
  const competence = shiftMonth(reference, 0);
  for (const [code, linkedDebts] of linked) {
    for (const debt of linkedDebts) {
      if (present.has(code) || debt.paidInstallments >= debt.installments) continue;
      // Só alerta se a competência cai dentro do prazo da dívida (contracheque antigo não acusa).
      const start = debt.startDate.slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(start)) continue;
      const end = shiftMonth(start, debt.installments - 1);
      if (shiftMonth(start, 0) <= competence && competence <= end) {
        plan.push({ kind: 'missing', debtId: debt.id, name: debt.name, paid: debt.paidInstallments, total: debt.installments });
      }
    }
  }
  return plan;
}
