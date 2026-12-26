/**
 * P15 · R12 — folha salva como referência nas outras telas (Hoje, Planejamento, Gêmeo e Calendário).
 *
 * É só leitura e nunca entra em conta: o caixa continua vindo de Movimentações, então o
 * salário não é contado duas vezes. Sem folha salva não há referência (nunca R$ 0,00).
 *
 * Puro: sem I/O. Centavos inteiros. Datas civis em YYYY-MM-DD.
 */
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask } from '../../shared/types/transaction';
import { decimoNames, foldRubric } from './annualEarningsComposition';
import { rubricOf, shiftMonth, type LoanDebt } from './payrollLoans';
import { suggestedPayDate } from './payrollPayDay';
import type { RhnetPreview } from './readRhnetPayslip';
import type { SavedMonth } from './savedPayroll';

export type PayrollReference = Pick<SavedMonth, 'source' | 'label' | 'reference' | 'net'>;

const monthNumber = (reference: string) => Number(reference.slice(0, 4)) * 12 + Number(reference.slice(5, 7)) - 1;

/**
 * Última folha de cada fonte, só das fontes em dia com a mais recente (até um mês de
 * atraso). Uma fonte antiga, de um vínculo encerrado, não é renda atual.
 */
export function latestPayrolls(index: readonly SavedMonth[]): PayrollReference[] {
  const latest = new Map<string, SavedMonth>();
  for (const row of index) {
    const current = latest.get(row.source);
    if (!current || current.reference < row.reference) latest.set(row.source, row);
  }
  const rows = [...latest.values()].sort((a, b) => b.reference.localeCompare(a.reference) || a.label.localeCompare(b.label, 'pt-BR'));
  const newest = rows[0];
  if (!newest) return [];
  return rows
    .filter(row => monthNumber(newest.reference) - monthNumber(row.reference) <= 1)
    .map(({ source, label, reference, net }) => ({ source, label, reference, net }));
}

export type PayrollPayment = PayrollReference & {
  date: string;
  /** true: a data é de outra competência; o valor da última folha serve só de referência. */
  estimated: boolean;
};

/** Pagamento da fonte no mês pedido ("YYYY-MM"), pelo dia lembrado neste aparelho. */
export function payrollPaymentIn(month: string, payroll: PayrollReference, day: number | undefined): PayrollPayment | null {
  if (!day) return null;
  const competence = shiftMonth(month, -1).slice(0, 7);
  // Meses anteriores ao da última folha já aconteceram: ficam em Movimentações, não na agenda.
  if (competence < payroll.reference) return null;
  return { ...payroll, date: suggestedPayDate(competence, day), estimated: competence !== payroll.reference };
}

/** Próximo pagamento a partir de hoje. */
export function nextPayrollPayment(today: string, payroll: PayrollReference, day: number | undefined): PayrollPayment | null {
  const month = today.slice(0, 7);
  const following = shiftMonth(month, 1).slice(0, 7);
  for (const candidate of [month, following]) {
    const payment = payrollPaymentIn(candidate, payroll, day);
    if (payment && payment.date >= today) return payment;
  }
  return null;
}

/** Salário já cadastrado como receita fixa: a agenda mostra a receita, não as duas. */
export function hasSalaryRecurring(tasks: readonly Pick<RecurringTask, 'active' | 'type' | 'category'>[]): boolean {
  return tasks.some(task => task.active && (task.type === 'entrada' || task.type === 'receita') && task.category === 'Salário');
}

/** Competências (das folhas lidas) em que houve rubrica de 13º, da mais nova para a mais antiga. */
export function decimoMonths(sheets: readonly RhnetPreview[]): { reference: string; cents: Centavos }[] {
  return sheets.flatMap(sheet => {
    const cents = sheet.items
      .filter(item => item.nature === 'Provento' && decimoNames.test(foldRubric(item.description)))
      .reduce((sum, item) => sum + item.cents, 0);
    return cents > 0 ? [{ reference: sheet.reference, cents: cents as Centavos }] : [];
  }).sort((a, b) => b.reference.localeCompare(a.reference));
}

export type LoanEnd = { debtId: string; name: string; left: number; endMonth: string };

/** Fim previsto dos consignados vinculados à folha: a competência da última parcela. */
export function payrollLoanEnds(debts: readonly LoanDebt[]): LoanEnd[] {
  return debts.flatMap(debt => {
    if (!debt.active || debt.category !== 'emprestimo' || !rubricOf(debt.name)) return [];
    const start = debt.startDate.slice(0, 7);
    const left = debt.installments - debt.paidInstallments;
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(start) || left <= 0) return [];
    return [{
      debtId: debt.id, name: debt.name.replace(/ \(rubrica \d{6}\)$/, ''), left,
      endMonth: shiftMonth(start, debt.installments - 1).slice(0, 7),
    }];
  }).sort((a, b) => a.endMonth.localeCompare(b.endMonth) || a.name.localeCompare(b.name, 'pt-BR'));
}
