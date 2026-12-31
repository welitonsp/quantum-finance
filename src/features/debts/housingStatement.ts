/**
 * «Demonstrativo de Evolução - Habitação» da Caixa: saldo, parcelas e próxima prestação do
 * financiamento da casa (SAC). Puro, centavos inteiros. Só passa se os números combinarem entre si.
 */
import Decimal from 'decimal.js';
import type { Debt, DebtUpdateDTO } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import { parseImportedMoneyToCentavos } from '../../shared/lib/importMoneyParser';
import type { Centavos } from '../../shared/types/money';
import { folded, LoanContractError, type PdfCell } from './loanContract';

export interface HousingStatement {
  asOf: string;
  balanceOn: string;
  balanceCents: Centavos;
  monthlyRate: number;
  installments: number;
  paid: number;
  /** Próxima prestação, já com seguro e taxas. */
  next: { dueOn: string; totalCents: Centavos; insuranceCents: Centavos };
  overdue: { count: number; totalCents: Centavos };
  /** Pago no ano do documento, pelas prestações que ele lista. */
  paidInYear: { year: string; count: number; totalCents: Centavos };
}

const DATE = /^(\d{2})\/(\d{2})\/(\d{2}|20\d{2})$/;
const MONEY = /^(?:R\$ )?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})$/;
const SAME = 3;

const fail = (): never => {
  throw new LoanContractError('Não consegui conferir as contas deste documento. Use o PDF original do «Demonstrativo de Evolução - Habitação», baixado do banco.');
};
function iso(text: string): string {
  const m = DATE.exec(text);
  return m ? `${m[3]!.length === 2 ? '20' : ''}${m[3]}-${m[2]}-${m[1]}` : fail();
}
function cents(text: string | undefined): Centavos {
  const m = MONEY.exec(text ?? '');
  return m ? parseImportedMoneyToCentavos(m[1]!) : fail();
}
const sum = (values: readonly number[]): Centavos => values.reduce((total, value) => total + value, 0) as Centavos;

export const isHousingStatement = (pages: readonly (readonly PdfCell[])[]): boolean =>
  !!pages[0]?.some(c => folded(c.text).startsWith('DEMONSTRATIVO DE EVOLUCAO - HABITACAO'));

export function parseHousingStatement(pages: readonly (readonly PdfCell[])[]): HousingStatement {
  const cells = pages[0] ?? [];
  /** Valor na mesma linha do rótulo, à direita. */
  const beside = (label: string, pattern: RegExp): string => {
    const at = cells.find(c => folded(c.text).startsWith(label)) ?? fail();
    return cells.filter(c => c.x > at.x && Math.abs(c.y - at.y) <= SAME && pattern.test(c.text)).sort((a, b) => a.x - b.x)[0]?.text ?? fail();
  };
  if (beside('SISTEMA DE AMORTIZACAO', /^\p{L}+$/u) !== 'SAC') {
    throw new LoanContractError('Por enquanto só leio financiamento da casa no sistema SAC.');
  }
  const months = (label: string) => Number(beside(label, /^\d{1,3} meses$/).split(' ')[0]);
  const installments = months('PRAZO DO FINANCIAMENTO');
  const left = months('PRAZO REMANESCENTE');
  const paid = installments - left;
  const balanceLabel = cells.find(c => folded(c.text).startsWith('SALDO DEVEDOR TEORICO')) ?? fail();
  const balanceCents = cents(cells.filter(c => c.x > balanceLabel.x && c.y < balanceLabel.y && balanceLabel.y - c.y < 14 && MONEY.test(c.text))[0]?.text);
  const asOf = iso(beside('DATA GERACAO', DATE));

  // Prestação paga começa com duas datas (vencimento e pagamento); a que está em aberto, com uma.
  const rows = cells.filter(c => DATE.test(c.text) && c.x < 60).map(first => {
    const row = cells.filter(c => Math.abs(c.y - first.y) <= SAME).sort((a, b) => a.x - b.x);
    return {
      dates: row.filter(c => DATE.test(c.text)).map(c => iso(c.text)),
      number: Number(row.find(c => /^\d{1,3}$/.test(c.text))?.text),
      money: row.filter(c => MONEY.test(c.text)).map(c => cents(c.text)),
    };
  });
  const paidRows = rows.filter(r => r.dates.length === 2);
  const openRows = rows.filter(r => r.dates.length === 1).map(r => ({
    dueOn: r.dates[0]!, number: r.number, totalCents: r.money[r.money.length - 1] ?? fail(), insuranceCents: r.money[1] ?? fail(), sumCents: sum(r.money.slice(0, 3)),
  })).sort((a, b) => a.number - b.number);
  const overdue = openRows.filter(r => r.dueOn < asOf);
  const next = openRows.find(r => r.dueOn >= asOf) ?? fail();

  const rate = new Decimal(beside('TAXA DE JUROS CONTRATUAL NOMINAL', /^\d{1,2}(?:,\d+)?%$/).slice(0, -1).replace(',', '.')).div(1200);
  const perMonth = new Decimal(balanceCents).div(left || 1);
  // A prestação tem de ser o saldo dividido pelas que faltam, mais os juros, com folga para a correção.
  const expected = perMonth.plus(rate.times(balanceCents)).plus(next.insuranceCents);
  if (paid < 0 || left <= 0 || paidRows.some(r => r.number > paid) || next.number !== paid + 1 + overdue.length
    || (!overdue.length && Math.abs(next.sumCents - next.totalCents) > 2)
    || expected.minus(next.totalCents).abs().greaterThan(expected.times('0.05'))) fail();

  const year = asOf.slice(0, 4);
  const inYear = paidRows.filter(r => r.dates[1]!.startsWith(year));
  return {
    asOf, balanceOn: iso(beside('SALDO DEVEDOR TEORICO', DATE)), balanceCents,
    monthlyRate: rate.toDecimalPlaces(6).toNumber(), installments, paid,
    next: { dueOn: next.dueOn, totalCents: next.totalCents, insuranceCents: next.insuranceCents },
    overdue: { count: overdue.length, totalCents: sum(overdue.map(r => r.totalCents)) },
    paidInYear: { year, count: inYear.length, totalCents: sum(inYear.map(r => r.money[r.money.length - 2] ?? fail())) },
  };
}

export const debtsForHousing = (statement: HousingStatement, debts: readonly Debt[]): Debt[] =>
  debts.filter(d => d.active && d.category === 'financiamento' && d.installments === statement.installments);

export interface HousingComparison {
  appLeft: number;
  bankLeft: number;
  differenceCents: Centavos;
  update: DebtUpdateDTO;
  /** Mesma contagem e mesma prestação; o saldo só difere pela correção do mês. */
  upToDate: boolean;
}

export function compareHousing(statement: HousingStatement, debt: Debt): HousingComparison {
  const bankLeft = statement.installments - statement.paid;
  const appLeft = debt.installments - debt.paidInstallments;
  const { balanceCents: remainingCents, monthlyRate: interestRate } = statement;
  const terms = { remainingCents, interestRate, installments: statement.installments, paidInstallments: statement.paid, amortization: 'sac' as const };
  // O que passa de amortização e juros é seguro e taxa: assim a prestação do app é a do banco.
  const monthlyFeeCents = Math.max(0, statement.next.totalCents - debtInstallment({ ...terms, monthlyFeeCents: 0 as Centavos }).totalCents) as Centavos;
  const differenceCents = (debt.remainingCents - remainingCents) as Centavos;
  return {
    appLeft, bankLeft, differenceCents,
    update: { ...terms, monthlyFeeCents, totalCents: Math.max(debt.totalCents, remainingCents) as Centavos },
    upToDate: appLeft === bankLeft && (debt.amortization ?? 'price') === 'sac'
      && Math.abs(debtInstallment(debt).totalCents - statement.next.totalCents) <= 100
      && Math.abs(differenceCents) <= remainingCents * 0.003,
  };
}
