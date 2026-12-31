/**
 * «Planilha de Evolução do Contrato» da Caixa: lê o contrato e compara com a dívida cadastrada.
 * Puro, centavos inteiros. O documento inteiro só passa se as contas dele fecharem.
 */
import Decimal from 'decimal.js';
import type { Debt, DebtCreateDTO, DebtUpdateDTO } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import { parseImportedMoneyToCentavos } from '../../shared/lib/importMoneyParser';
import type { Centavos } from '../../shared/types/money';
import { isPayrollLoanDebt, shiftMonth } from '../remuneracao/payrollLoans';
import { impliedMonthlyRate } from './loanTerms';

/** Texto e posição na página; `y` cresce para cima. */
export type PdfCell = { text: string; x: number; y: number };

export interface OpenInstallment { number: number; dueOn: string; dueCents: Centavos; principalCents: Centavos }

export interface LoanContract {
  asOf: string;
  contractedOn: string;
  installmentCents: Centavos;
  financedCents: Centavos;
  monthlyRate: number;
  /** Saldo devedor na data da posição, com os juros corridos até ali. */
  balanceCents: Centavos;
  payroll: boolean;
  /** Parcelas do contrato, sem contar as prorrogadas. */
  installments: number;
  paid: number;
  open: OpenInstallment[];
  /** Vencimento das parcelas que o banco empurrou para o fim do contrato. */
  postponed: string[];
}

export class LoanContractError extends Error {}

const DATE = /(\d{2})\/(\d{2})\/(20\d{2})/;
const MONEY = /(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?!\d)/;
/** Uma linha da tabela ocupa até duas linhas de texto. */
const ROW_HEIGHT = 14;
const SAME = 3;

const fail = (message = 'Não consegui conferir as contas deste documento. Use o PDF original da «Planilha de Evolução do Contrato», baixado do banco.'): never => {
  throw new LoanContractError(message);
};
export const folded = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();

function isoDate(text: string | undefined): string {
  const m = DATE.exec(text ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : fail();
}
function cents(text: string | undefined): Centavos {
  const m = MONEY.exec(text ?? '');
  return m ? parseImportedMoneyToCentavos(m[0]) : fail();
}
const sum = (rows: readonly OpenInstallment[], key: 'dueCents' | 'principalCents'): Centavos =>
  rows.reduce((total, row) => total + row[key], 0) as Centavos;

/** Valor impresso logo abaixo do rótulo, na mesma coluna. */
function below(cells: readonly PdfCell[], label: string, pattern: RegExp): string {
  const at = cells.find(c => folded(c.text).startsWith(label)) ?? fail();
  const found = cells
    .filter(c => Math.abs(c.x - at.x) <= SAME && c.y < at.y && at.y - c.y < 40 && pattern.test(c.text))
    .sort((a, b) => b.y - a.y)[0];
  return found?.text ?? fail();
}

export function parseLoanContract(pages: readonly (readonly PdfCell[])[]): LoanContract {
  const [first = []] = pages;
  if (!first.some(c => folded(c.text) === 'PLANILHA DE EVOLUCAO DO CONTRATO')) {
    fail('Este PDF não é a «Planilha de Evolução do Contrato» nem o «Demonstrativo de Evolução - Habitação» da Caixa.');
  }
  if (!/PRICE/i.test(below(first, 'SISTEMA DE AMORTIZACAO', /\p{L}{3}/u))) {
    fail('Por enquanto só leio contratos com parcela fixa (tabela Price).');
  }
  const position = first.find(c => folded(c.text).startsWith('POSICAO DA DIVIDA EM'));
  const balanceLabel = first.find(c => folded(c.text).startsWith('SALDO DEVEDOR')) ?? fail();
  const balance = first.find(c => c.x > balanceLabel.x && Math.abs(c.y - balanceLabel.y) <= SAME && MONEY.test(c.text));
  const rate = /(\d{1,2}),(\d{1,4})\s*%/.exec(below(first, 'TAXA DE JUROS MENSAL', /%/)) ?? fail();

  const all: { number: number; dueOn: string; status: string; dueCents: Centavos; principalCents: Centavos; interestCents: Centavos }[] = [];
  for (const page of pages) {
    const header = (label: string) => page.find(c => folded(c.text).startsWith(label))?.x;
    const starts = page.filter(c => /^\d{1,3}$/.test(c.text) && page.some(o => /^Parcela/i.test(o.text) && Math.abs(o.y - c.y) <= SAME && o.x > c.x));
    if (!starts.length) continue;
    const columns = { principal: header('AMORTIZACAO') ?? fail(), interest: header('CONTRATUAIS') ?? fail(), late: header('ATRASO/MORA') ?? fail() };
    for (const start of starts) {
      const row = page.filter(c => c.y <= start.y + SAME && c.y > start.y - ROW_HEIGHT && c.x > start.x).sort((a, b) => b.y - a.y || a.x - b.x);
      const between = (from: number, to: number) => row.filter(c => c.x >= from - SAME && c.x < to - SAME).map(c => c.text).join(' ');
      const left = between(start.x, columns.principal);
      all.push({
        number: Number(start.text), dueOn: isoDate(left), status: folded(left), dueCents: cents(left),
        principalCents: cents(between(columns.principal, columns.interest)),
        interestCents: cents(between(columns.interest, columns.late)),
      });
    }
  }
  if (!all.length || all.some((row, i) => row.number !== i + 1 || (i > 0 && row.dueOn <= all[i - 1]!.dueOn))) fail();

  const postponed = all.filter(row => row.status.includes('PRORROGADA'));
  const paidRows = all.filter(row => /\bPAGA\b/.test(row.status));
  const openRows = all.filter(row => !postponed.includes(row) && !paidRows.includes(row));
  const asOf = isoDate(position?.text);
  const balanceCents = cents(balance?.text);
  if (openRows.some(row => Math.abs(row.principalCents + row.interestCents - row.dueCents) > 2)) fail();
  const open = openRows.map(({ number, dueOn, dueCents, principalCents }) => ({ number, dueOn, dueCents, principalCents }));
  // O saldo é o capital em aberto mais, no máximo, os juros corridos do mês.
  const accrued = balanceCents - sum(open, 'principalCents');
  const late = open.some(row => row.dueOn < asOf);
  if (accrued < -2 || (!late && accrued > (openRows[0]?.interestCents ?? 0) * 1.2 + 2)) fail();

  return {
    asOf,
    contractedOn: isoDate(below(first, 'DATA DA CONTRATACAO', DATE)),
    installmentCents: cents(below(first, 'VALOR DA PARCELA', MONEY)),
    financedCents: cents(below(first, 'VALOR TOTAL DO EMPRESTIMO', MONEY)),
    monthlyRate: new Decimal(`${rate[1]}.${rate[2]}`).div(100).toNumber(),
    balanceCents,
    payroll: first.some(c => folded(c.text).startsWith('DESCONTO EM FOLHA')),
    installments: all.length - postponed.length,
    paid: paidRows.length,
    open,
    postponed: postponed.map(row => row.dueOn),
  };
}

/** Parcelas em aberto com os juros até o fim. */
export const openTotalCents = (contract: Pick<LoanContract, 'open'>): Centavos => sum(contract.open, 'dueCents');

/** Dívidas que podem ser este contrato: a parcela é a mesma, com folga de R$ 1. */
export function debtsForContract(contract: LoanContract, debts: readonly Debt[]): Debt[] {
  return debts.filter(d => d.active && (d.category === 'emprestimo' || d.category === 'financiamento')
    && (!isPayrollLoanDebt(d) || contract.payroll)
    && Math.abs(debtInstallment(d).totalCents - contract.installmentCents) <= 100);
}

export interface ContractComparison {
  /** Parcelas que faltam no app; no consignado, a contagem é a da folha. */
  appLeft: number;
  /** Parcelas em aberto no banco que a folha já descontou, pela data, e o banco ainda não baixou. */
  withheld: OpenInstallment[];
  /** Parcelas que a folha ainda prevê a mais (+) ou a menos (−) que o banco. Zero fora da folha. */
  extraInPayroll: number;
  /** O que gravar; nulo se a contagem não permite. */
  update: DebtUpdateDTO | null;
  /** A dívida já está com estes números. */
  upToDate: boolean;
}

const rateFor = (contract: LoanContract, rows: readonly OpenInstallment[]): number =>
  impliedMonthlyRate(sum(rows, 'principalCents'), contract.installmentCents, rows.length) ?? contract.monthlyRate;

/**
 * Compara o contrato com a dívida. No consignado a contagem da folha é mantida, porque é por ela
 * que o próximo contracheque avança; o saldo passa a ser o capital das últimas parcelas do banco.
 * A folha de um mês paga a parcela que vence no mês seguinte.
 */
export function compareContract(contract: LoanContract, debt: Debt): ContractComparison {
  const payroll = isPayrollLoanDebt(debt);
  const appLeft = debt.installments - debt.paidInstallments;
  let withheld: OpenInstallment[] = [];
  if (payroll && debt.paidInstallments > 0) {
    const covered = shiftMonth(debt.startDate.slice(0, 7), debt.paidInstallments).slice(0, 7);
    withheld = contract.open.filter(row => row.dueOn.slice(0, 7) <= covered);
  }
  const extraInPayroll = payroll ? appLeft - (contract.open.length - withheld.length) : 0;
  const left = payroll ? appLeft : contract.open.length;
  if (left <= 0 || left > contract.open.length) return { appLeft, withheld, extraInPayroll, update: null, upToDate: false };

  const rows = contract.open.slice(-left);
  const remainingCents = sum(rows, 'principalCents');
  const update: DebtUpdateDTO = {
    totalCents: Math.max(contract.financedCents, remainingCents) as Centavos,
    remainingCents, interestRate: rateFor(contract, rows), amortization: 'price',
    ...(payroll ? {} : { installments: contract.installments, paidInstallments: contract.installments - left }),
  };
  const upToDate = (Object.keys(update) as (keyof DebtUpdateDTO)[]).every(key => {
    if (key === 'interestRate') return Math.abs(debt.interestRate - (update.interestRate ?? 0)) < 0.00001;
    return (key === 'amortization' ? debt.amortization ?? 'price' : debt[key]) === update[key];
  });
  return { appLeft, withheld, extraInPayroll, update, upToDate };
}

/** Dívida nova a partir do contrato. Consignado não entra por aqui: o vínculo com a folha vem do contracheque. */
export function debtFromContract(contract: LoanContract, name: string): DebtCreateDTO | null {
  const [next] = contract.open;
  if (contract.payroll || !next) return null;
  const remainingCents = sum(contract.open, 'principalCents');
  return {
    name, creditor: 'Caixa', category: 'emprestimo', active: true, amortization: 'price',
    totalCents: Math.max(contract.financedCents, remainingCents) as Centavos,
    remainingCents, interestRate: rateFor(contract, contract.open),
    installments: contract.installments, paidInstallments: contract.installments - contract.open.length,
    dueDayOfMonth: Number(next.dueOn.slice(8, 10)), startDate: contract.contractedOn,
  };
}
