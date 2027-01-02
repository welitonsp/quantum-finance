/**
 * Quanto a pessoa já deve em cada mês: faturas dos cartões, parcelas de dívidas,
 * contas cadastradas e contas que se repetem no extrato. Puro, só leitura, centavos inteiros.
 *
 * Sem contar em dobro:
 * - até 35 dias à frente, contas e parcelas vêm só de `my_bills` (a situação sai do banco);
 *   depois disso, são projetadas aqui a partir do cadastro;
 * - a compra no cartão entra pela fatura, e o pagamento da fatura nunca entra;
 * - a conta achada no extrato fica fora se já está cadastrada, se é fatura, se sai no
 *   cartão ou se tem o valor da parcela de uma dívida (o Pix que paga o financiamento).
 */
import type { Debt } from '../../hooks/useDebts';
import { calcRemainingAfterPaymentCents, debtInstallment } from '../../lib/debtMath';
import { upcomingInvoices } from '../../lib/cardInstallments';
import { invoiceCompetenciaForDate, invoiceDueDateISO } from '../../lib/cardProjection';
import { isRecurringIncome, recurringCents } from '../../lib/recurringSummary';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { Centavos } from '../../shared/types/money';
import type { CreditCard, RecurringTask, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense } from '../../utils/transactionUtils';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { scheduledDueDate } from '../simulation/recurringDueDate';
import type { Bill, BillStatus } from './bills';
import { unregisteredBills } from './billSuggestions';

/** 'prevista' = achada no extrato, ainda não cadastrada: é estimativa. */
export type DebtGroup = 'cartao' | 'divida' | 'fixa' | 'prevista';
export const DEBT_GROUPS: readonly DebtGroup[] = ['cartao', 'divida', 'fixa', 'prevista'];
export const DEBT_MONTHS = 12;
/** Até onde `my_bills` enxerga. */
const BANK_DAYS = 35;
/** Do dia 25 em diante, a pergunta é sobre o mês que vai começar. */
const NEXT_MONTH_FROM_DAY = 25;

export interface MonthDebtItem {
  key: string;
  debtId?: string;
  group: DebtGroup;
  description: string;
  detail: string;
  dueDate: string;
  cents: Centavos;
  status: BillStatus;
  /** Chave de "não é conta" (só nas previstas). */
  hideKey?: string;
}

export interface MonthDebt {
  month: string;
  items: MonthDebtItem[];
  totalCents: Centavos;
  paidCents: Centavos;
  openCents: Centavos;
  /** Parte do total que é estimativa pelo extrato. */
  estimatedCents: Centavos;
  groupCents: Record<DebtGroup, Centavos>;
  /** O que falta pagar, por tipo: soma `openCents`. */
  openGroupCents: Record<DebtGroup, Centavos>;
}

export interface MonthlyDebts {
  months: MonthDebt[];
  /** Mês em destaque: o atual ou, do dia 25 em diante, o próximo. */
  focusMonth: string;
  /** Pagamentos do extrato que já são parcela de uma dívida. */
  sameAsDebt: { label: string; debtName: string }[];
  /** Vencidas em meses anteriores sem pagamento registrado: fora da soma. */
  uncheckedBefore: number;
}

export interface MonthlyDebtInput {
  today: string;
  bills: readonly Bill[];
  tasks: readonly RecurringTask[];
  debts: readonly Debt[];
  cards: readonly CreditCard[];
  transactions: readonly Transaction[];
  /** Contas achadas que a pessoa disse que não são conta. */
  hiddenKeys?: readonly string[];
}

const pad = (n: number) => String(n).padStart(2, '0');

export function addMonths(month: string, delta: number): string {
  const total = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + delta;
  return `${Math.floor(total / 12)}-${pad((total % 12) + 1)}`;
}

function addDays(iso: string, days: number): string {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + days)).toISOString().slice(0, 10);
}

const lastDayOf = (month: string) => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

/** Mesma conta de `debt_due` no banco: sem o dia no mês, vale o dia 28. */
const debtDue = (day: number, month: string) => `${month}-${pad(day <= lastDayOf(month) ? day : 28)}`;

export function debtFocusMonth(today: string): string {
  const month = today.slice(0, 7);
  return Number(today.slice(8, 10)) >= NEXT_MONTH_FROM_DAY ? addMonths(month, 1) : month;
}

const GROUP_OF_KIND: Record<Bill['kind'], DebtGroup> = { cartao: 'cartao', divida: 'divida', conta: 'fixa' };

export function buildMonthlyDebts(input: MonthlyDebtInput): MonthlyDebts {
  const { today, bills, tasks, cards, transactions } = input;
  const thisMonth = today.slice(0, 7);
  const months = Array.from({ length: DEBT_MONTHS }, (_, i) => addMonths(thisMonth, i));
  const horizon = addDays(today, BANK_DAYS);
  const debts = input.debts.filter(d => d.active && d.remainingCents > 0 && !isPayrollLoanDebt(d));
  const items: MonthDebtItem[] = [];
  let uncheckedBefore = 0;

  // 1. O que o banco já conhece, com a situação de cada um.
  for (const bill of bills) {
    if (bill.status === 'a_conferir' && bill.dueDate.slice(0, 7) < thisMonth) { uncheckedBefore += 1; continue; }
    items.push({
      key: `${bill.kind}:${bill.key}`,
      ...(bill.kind === 'divida' ? { debtId: bill.refId } : {}),
      group: GROUP_OF_KIND[bill.kind],
      description: bill.description,
      detail: bill.kind === 'cartao' ? (bill.partial ? 'Fatura aberta, valor até agora' : 'Fatura fechada')
        : bill.kind === 'divida' ? 'Parcela' : 'Conta cadastrada',
      dueDate: bill.dueDate,
      cents: bill.amountCents,
      status: bill.status,
    });
  }

  // 2. Faturas: a fechada vem do banco; a aberta e as próximas, com as parcelas já contratadas.
  const activeCards = cards.filter(c => c.active !== false);
  for (const card of activeCards) {
    for (const invoice of upcomingInvoices(card, transactions as Transaction[], today)) {
      const key = `cartao:${card.id}:${invoice.competencia}`;
      const listed = items.find(i => i.key === key);
      if (listed) {
        // O banco só soma o que já foi lançado na fatura aberta; as parcelas dela também são devidas.
        if (invoice.status === 'aberta' && listed.status !== 'paga') listed.cents = invoice.totalCents;
        continue;
      }
      items.push({
        key, group: 'cartao', description: card.name, dueDate: invoice.dueDateISO, cents: invoice.totalCents, status: 'a_vencer',
        detail: invoice.status === 'fechada' ? 'Fatura fechada'
          : invoice.status === 'aberta' ? 'Fatura aberta, valor até agora' : 'Parcelas já compradas',
      });
    }
  }

  // 3. Contas cadastradas depois do alcance do banco. Conta no cartão cai na fatura dela.
  for (const task of tasks) {
    if (task.active === false || isRecurringIncome(task)) continue;
    const card = task.cardId ? activeCards.find(c => c.id === task.cardId) : undefined;
    if (task.cardId && !card) continue;
    for (const month of card ? [addMonths(thisMonth, -1), ...months] : months) {
      if (task.frequency === 'anual' && Number(month.slice(5, 7)) !== task.dueMonth) continue;
      if (task.lastExecutedMonth && task.lastExecutedMonth >= month) continue;
      const due = scheduledDueDate(new Date(+month.slice(0, 4), +month.slice(5, 7) - 1, 1), task);
      if (!due) continue;
      const date = todayLocalISO(due);
      if (date <= (card ? today : horizon)) continue;
      items.push({
        key: `conta:${task.id}:${month}`, group: 'fixa', description: task.description,
        detail: card ? `Entra na fatura ${card.name}` : 'Conta cadastrada', cents: recurringCents(task), status: 'a_vencer',
        dueDate: card ? invoiceDueDateISO(invoiceCompetenciaForDate(date, card.closingDay), card.closingDay, card.dueDay) : date,
      });
    }
  }

  // 4. Parcelas das dívidas: as que o banco já mostra em aberto contam no número de parcelas.
  for (const debt of debts) {
    let state: Debt = debt;
    const next = () => {
      const part = debtInstallment(state);
      const left = state.installments - state.paidInstallments;
      const remaining = state.amortization === 'sac' || state.fixedPaymentCents
        ? Math.max(0, state.remainingCents - part.principalCents)
        : calcRemainingAfterPaymentCents(state.remainingCents, state.interestRate, left);
      state = { ...state, remainingCents: remaining as Centavos, paidInstallments: state.paidInstallments + 1 };
      return part.totalCents;
    };
    const open = bills.filter(b => b.kind === 'divida' && b.refId === debt.id && b.status !== 'paga').length;
    for (let i = 0; i < open; i++) next();
    for (const month of months) {
      const dueDate = debtDue(debt.dueDayOfMonth, month);
      if (dueDate <= horizon || dueDate < debt.startDate) continue;
      if (bills.some(b => b.kind === 'divida' && b.refId === debt.id && b.month === month)) continue;
      const cents = next();
      if (cents <= 0) break;
      items.push({ key: `divida:${debt.id}:${month}`, group: 'divida', debtId: debt.id, description: debt.name, detail: 'Parcela', dueDate, cents, status: 'a_vencer' });
    }
  }

  // 5. Parcelas lançadas para frente fora do cartão (carnê, boleto parcelado).
  for (const tx of transactions) {
    if (!tx.installmentGroupId || tx.cardId || tx.isDeleted || tx.deletedAt || !isExpense(tx.type)) continue;
    const date = (tx.date ?? '').slice(0, 10);
    if (date.slice(0, 7) < thisMonth) continue;
    items.push({
      key: `parcela:${tx.id}`, group: 'fixa', description: tx.description, detail: 'Compra parcelada',
      dueDate: date, cents: getTransactionAbsCentavos(tx), status: date <= today ? 'paga' : 'a_vencer',
    });
  }

  // 6. O que se repete no extrato e ninguém cadastrou: escola, energia, água.
  const sameAsDebt: MonthlyDebts['sameAsDebt'] = [];
  for (const { bill, paidDebt, coveredFrom, taskId } of unregisteredBills({ today, tasks, debts, transactions, hiddenKeys: input.hiddenKeys ?? [] })) {
    if (paidDebt) { sameAsDebt.push({ label: bill.label, debtName: paidDebt.name }); continue; }
    for (const month of months) {
      if (coveredFrom && month >= coveredFrom) break;
      const paid = month === thisMonth && bill.status === 'paid';
      // Pago neste mês, mas ligado à mesma conta no mês seguinte (a de janeiro paga em 30/12): já conta lá.
      if (paid && taskId && bills.some(b => b.kind === 'conta' && b.refId === taskId && b.status === 'paga'
        && b.dueDate.slice(0, 7) !== month && b.paidOn === bill.paidDate)) continue;
      items.push({
        key: `prevista:${bill.key}:${month}`, group: 'prevista', description: bill.label, hideKey: bill.key,
        detail: `${bill.category}, prevista pelo extrato`,
        dueDate: paid ? bill.paidDate! : `${month}-${pad(Math.min(bill.typicalDay, lastDayOf(month)))}`,
        cents: (paid ? bill.paidCents! : bill.typicalCents) as Centavos,
        status: paid ? 'paga' : month === thisMonth && bill.status === 'late' ? 'a_conferir' : 'a_vencer',
      });
    }
  }

  // O atrasado de meses anteriores é dívida do mês atual.
  const byMonth = new Map<string, MonthDebtItem[]>(months.map(m => [m, []]));
  for (const item of items) {
    const due = item.dueDate.slice(0, 7);
    byMonth.get(due < thisMonth ? thisMonth : due)?.push(item);
  }
  const sum = (list: readonly MonthDebtItem[]) => list.reduce((total, i) => total + i.cents, 0) as Centavos;

  return {
    focusMonth: debtFocusMonth(today),
    sameAsDebt,
    uncheckedBefore,
    months: months.map(month => {
      const list = byMonth.get(month)!.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || b.cents - a.cents);
      const paid = list.filter(i => i.status === 'paga');
      const byGroup = (of: readonly MonthDebtItem[]) => Object.fromEntries(DEBT_GROUPS.map(g => [g, sum(of.filter(i => i.group === g))])) as Record<DebtGroup, Centavos>;
      const groupCents = byGroup(list);
      const totalCents = sum(list);
      const paidCents = sum(paid);
      return {
        month, items: list, totalCents, paidCents, openCents: (totalCents - paidCents) as Centavos,
        estimatedCents: groupCents.prevista, groupCents, openGroupCents: byGroup(list.filter(i => i.status !== 'paga')),
      };
    }),
  };
}

/** Usa a mesma agenda de Contas a pagar. null exige conferência, [] é uma agenda vazia. */
export function debtSchedule(today: string, bills: readonly Bill[] | null | undefined,
  debts: readonly Debt[], transactions: readonly Transaction[], tasks: readonly RecurringTask[], days = 90) {
  const active = debts.filter(d => d.active && d.remainingCents > 0 && !isPayrollLoanDebt(d));
  if (bills === null) return null;
  if (bills === undefined) return active.length ? null : [];
  const end = addDays(today, days);
  const rows = bills.filter(b => b.kind === 'divida');
  const ids = new Set(active.map(d => d.id));
  const seen = new Set<string>();
  for (const row of rows) {
    if (seen.has(row.key)) return null;
    seen.add(row.key);
    if (row.status === 'paga') {
      if (!row.paidOn || row.paidOn > today) return null;
    } else if (row.status !== 'a_vencer' || row.dueDate <= today || !ids.has(row.refId)
      || row.month !== row.dueDate.slice(0, 7) || row.amountCents <= 0) return null;
  }
  const boundary = addDays(today, BANK_DAYS);
  for (const d of active) {
    if (d.paidInstallments >= d.installments || !Number.isFinite(d.interestRate)
      || !Number.isInteger(d.dueDayOfMonth) || d.dueDayOfMonth < 1 || d.dueDayOfMonth > 31) return null;
    // Uma ocorrência ausente na janela do banco não é uma parcela de valor zero.
    let remaining = d.installments - d.paidInstallments;
    for (let m = today.slice(0, 7); m <= boundary.slice(0, 7) && remaining > 0; m = addMonths(m, 1)) {
      const due = debtDue(d.dueDayOfMonth, m);
      if (due <= today || due < d.startDate || due > boundary || due > end) continue;
      const row = rows.find(r => r.refId === d.id && r.month === m);
      if (!row) return null;
      if (row.status !== 'paga') remaining--;
    }
  }
  const plan = buildMonthlyDebts({ today, bills: rows, debts: active, cards: [], tasks: [], transactions: [] });
  const events = plan.months.flatMap(m => m.items).filter(i => i.group === 'divida'
    && i.status !== 'paga' && i.dueDate > today && i.dueDate <= end);
  for (const e of events) {
    if (!Number.isSafeInteger(e.cents) || e.cents <= 0) return null;
    // Possível duplicidade: nunca conciliar automaticamente por valor e data.
    if (transactions.some(t => !t.isDeleted && !t.deletedAt && !t.cardId && t.installmentGroupId
      && isExpense(t.type) && t.date === e.dueDate && t.value_cents === e.cents)) return null;
    for (const task of tasks) {
      if (!task.active || task.cardId || isRecurringIncome(task) || recurringCents(task) !== e.cents) continue;
      if (task.frequency === 'anual' && task.dueMonth !== Number(e.dueDate.slice(5, 7))) continue;
      const due = scheduledDueDate(new Date(e.dueDate + 'T12:00:00'), task);
      if (due && todayLocalISO(due) === e.dueDate) return null;
    }
  }
  const links = new Map(active.map(d => [d.id, d.paymentTransactionIds ?? []]));
  return events.map(event => ({
    ...event,
    paymentTransactionIds: links.get(event.debtId ?? '') ?? [],
  }));
}
