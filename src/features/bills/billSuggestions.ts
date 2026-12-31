/**
 * Contas que se repetem no extrato e ninguém cadastrou. Puro e só leitura: quem
 * cadastra é a pessoa, pela pergunta em Hoje e em Contas a pagar.
 */
import type { Debt } from '../../hooks/useDebts';
import { debtInstallment, installmentTolerance } from '../../lib/debtMath';
import { catalogCategory } from '../../shared/data/categoryCatalog';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import { detectRecurringBills, trackedBills, type DetectedBill } from '../recurring/detectedBills';

export interface UnregisteredInput {
  today: string;
  tasks: readonly RecurringTask[];
  /** Dívidas ativas com saldo. */
  debts: readonly Debt[];
  transactions: readonly Transaction[];
  hiddenKeys: readonly string[];
}

export interface UnregisteredBill {
  bill: DetectedBill;
  /** Dívida cuja parcela tem este valor: o pagamento já está em Dívidas. */
  paidDebt: Debt | undefined;
  /** Já cadastrada, mas só a partir deste mês (AAAA-MM): antes dele ainda é previsão. */
  coveredFrom?: string;
  /** A conta cadastrada que a cobre a partir de `coveredFrom`. */
  taskId?: string | undefined;
}

const FIXED_SLACK_CENTS = 100;

export function unregisteredBills({ today, tasks, debts, transactions, hiddenKeys }: UnregisteredInput): UnregisteredBill[] {
  const hidden = new Set(hiddenKeys);
  const found = detectRecurringBills(transactions.filter(tx => !tx.cardId && !tx.installmentGroupId), today).bills
    .filter(bill => !bill.cardInvoice);
  const visible = found.filter(bill => !hidden.has(bill.key));
  // As visíveis primeiro: uma oculta de mesmo valor não toma o cadastro que é de outra.
  const tracked = trackedBills([...visible, ...found.filter(bill => hidden.has(bill.key))], tasks);
  const bills = visible.filter(bill => !tracked.has(bill.key));
  // Cada dívida fica só com o pagamento de valor mais próximo da parcela: uma conta
  // de R$ 240 não some por causa de uma parcela de R$ 250.
  const paidDebts = new Map<string, Debt>();
  for (const debt of debts) {
    const expected = debtInstallment(debt).totalCents;
    if (expected <= 0) continue;
    // Valor combinado não varia; as outras parcelas mudam com juros, seguro e correção.
    const slack = debt.fixedPaymentCents ? FIXED_SLACK_CENTS : installmentTolerance(expected);
    const gap = (bill: DetectedBill) => Math.abs(expected - bill.typicalCents);
    const [closest] = bills.filter(b => !paidDebts.has(b.key) && gap(b) <= slack).sort((a, b) => gap(a) - gap(b));
    if (closest) paidDebts.set(closest.key, debt);
  }
  const startingLater = found.flatMap((bill): UnregisteredBill[] => {
    const task = tracked.get(bill.key);
    const start = task?.startDate?.slice(0, 7);
    return start && start > today.slice(0, 7) && !hidden.has(bill.key) ? [{ bill, paidDebt: undefined, coveredFrom: start, taskId: task?.id }] : [];
  });
  return [...bills.map(bill => ({ bill, paidDebt: paidDebts.get(bill.key) })), ...startingLater];
}

/** Pagamento de fatura (inclusive de cartão que não está no app) não vira conta. */
const isInvoiceCategory = (category: string) => /^fatura\b/i.test(category) || catalogCategory(category)?.group === 'cartao';

/**
 * As que valem uma pergunta: valor parecido todo mês, fora parcelas de dívida,
 * faturas e as que a pessoa adiou. As maiores primeiro.
 */
export function billsToAsk(input: UnregisteredInput, askLater: Readonly<Record<string, string>>): DetectedBill[] {
  return unregisteredBills(input)
    .filter(({ bill, paidDebt, coveredFrom }) => !paidDebt && !coveredFrom && bill.steady && !isInvoiceCategory(bill.category)
      && !((askLater[bill.key] ?? '') > input.today))
    .map(({ bill }) => bill)
    .sort((a, b) => b.typicalCents - a.typicalCents || a.key.localeCompare(b.key));
}
