/**
 * integritySeal.ts — confere os números do app contra os lançamentos.
 * Motor puro, sem React e sem I/O. Centavos inteiros.
 *
 * Cada número que o banco informa (saldo de hoje das contas, lançamentos sem
 * conta, receitas e gastos do mês) é refeito aqui, um lançamento por vez, com as
 * regras do app. São duas contas independentes: se divergem, o app mostra a
 * diferença em vez de escolher uma delas.
 */
import type { Account, CreditCard, Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import {
  budgetFlowCents, budgetFlowDirection, getTransactionAbsCentavos, getTransactionCentavos, getTransactionOriginLabel,
} from '../utils/transactionUtils';
import { accountMove, type AccountMoveKind } from './accountStatement';
import { markInvoicesWithoutDetail } from './invoiceDetail';

export interface SealEntry { tx: Transaction; cents: number }

/** Parcela do número: uma abertura ou um grupo de lançamentos. */
export interface SealPart { label: string; cents: Centavos; entries: SealEntry[] }

export interface StatementProof {
  /** YYYY-MM-DD do saldo impresso no extrato. */
  date: string;
  /** Extrato menos o saldo do app naquele dia, refeito agora. */
  diffCents: Centavos;
}

export interface SealNumber {
  id: string;
  label: string;
  /** O que o banco informa e as telas mostram. */
  shownCents: Centavos;
  /** O mesmo número, refeito lançamento por lançamento. */
  rebuiltCents: Centavos;
  parts: SealPart[];
  /** De onde vieram os lançamentos: OFX, PDF, CSV, SMS ou Manual. */
  origins: Array<{ label: string; count: number }>;
  /** Só em contas: último saldo de extrato informado; null quando não há. */
  statement?: StatementProof | null;
}

export interface SealInput {
  todayISO: string;
  accounts: readonly Account[];
  cards: ReadonlyArray<Pick<CreditCard, 'id' | 'closingDay'>>;
  transactions: Transaction[];
  /** Saldo de hoje por conta (cash_position). */
  balances: ReadonlyMap<string, number>;
  unassignedCents: number;
  /** Totais do mês corrente (dashboard_totals). */
  month: { from: string; to: string; incomeCents: number; expenseCents: number };
  statements: ReadonlyArray<{ accountId: string; date: string; statementCents: number }>;
}

export interface SealResult {
  numbers: SealNumber[];
  /** Lançamentos lidos. */
  transactionCount: number;
  /** Contas de investimento: o valor delas é o que a pessoa informa. */
  informedAccounts: string[];
  /** Lançamentos sem valor válido em centavos: não entram em nenhuma soma. */
  invalidCount: number;
}

const MOVE_LABEL: Record<AccountMoveKind, string> = {
  entrada: 'Entradas',
  saida: 'Saídas',
  fatura: 'Pagamentos de fatura',
  'transferencia-entrada': 'Transferências recebidas',
  'transferencia-saida': 'Transferências enviadas',
};
const MOVE_ORDER: AccountMoveKind[] = ['entrada', 'transferencia-entrada', 'saida', 'fatura', 'transferencia-saida'];

const isActive = (tx: Transaction) => tx.isDeleted !== true && !tx.deletedAt;
const dateOf = (tx: Transaction) => String(tx.date ?? '').slice(0, 10);
const sum = (entries: readonly SealEntry[]) => entries.reduce((acc, e) => acc + e.cents, 0) as Centavos;

function push<K>(groups: Map<K, SealEntry[]>, key: K, entry: SealEntry): void {
  const list = groups.get(key);
  if (list) list.push(entry);
  else groups.set(key, [entry]);
}

function finish(base: Pick<SealNumber, 'id' | 'label'>, shownCents: number, parts: SealPart[]): SealNumber {
  const used = parts.filter(p => p.entries.length > 0 || p.cents !== 0);
  const counts = new Map<string, number>();
  for (const { tx } of used.flatMap(p => p.entries)) {
    const origin = getTransactionOriginLabel(tx);
    counts.set(origin, (counts.get(origin) ?? 0) + 1);
  }
  return {
    ...base,
    shownCents: shownCents as Centavos,
    rebuiltCents: used.reduce((acc, p) => acc + p.cents, 0) as Centavos,
    parts: used,
    origins: [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => b.count - a.count || a.label.localeCompare(b.label)),
  };
}

const part = (label: string, entries: SealEntry[]): SealPart => ({
  label, entries: entries.sort((a, b) => dateOf(b.tx).localeCompare(dateOf(a.tx))), cents: sum(entries),
});

/** O número bate quando as duas contas dão o mesmo valor, ao centavo. */
export const sealMatches = (n: SealNumber): boolean => n.shownCents === n.rebuiltCents;

export function buildIntegritySeal(input: SealInput): SealResult {
  const today = input.todayISO;
  const transactions = markInvoicesWithoutDetail(input.transactions.filter(isActive), input.cards);
  const numbers: SealNumber[] = [];

  const accounts = input.accounts.filter(a => a.type !== 'investimento');
  for (const account of accounts) {
    const shown = input.balances.get(account.id);
    if (shown === undefined) continue;
    const opening = account.openingBalance ?? 0;
    const groups = new Map<AccountMoveKind, SealEntry[]>();
    const last = input.statements.filter(s => s.accountId === account.id && s.date <= today)
      .sort((a, b) => b.date.localeCompare(a.date))[0];
    let atStatement = opening;
    for (const tx of transactions) {
      const date = dateOf(tx);
      if (date > today || (account.openingDate && date <= account.openingDate)) continue;
      const move = accountMove(tx, account.id);
      if (!move) continue;
      push(groups, move.kind, { tx, cents: move.deltaCents });
      if (last && date <= last.date) atStatement += move.deltaCents;
    }
    const parts = MOVE_ORDER.map(kind => part(MOVE_LABEL[kind], groups.get(kind) ?? []));
    const covered = last && (!account.openingDate || last.date >= account.openingDate);
    numbers.push({
      ...finish({ id: `conta:${account.id}`, label: `Saldo de hoje · ${account.name}` }, shown,
        [{ label: 'Saldo de abertura', cents: opening as Centavos, entries: [] }, ...parts]),
      statement: covered ? { date: last.date, diffCents: (last.statementCents - atStatement) as Centavos } : null,
    });
  }

  // Sem conta: compra e estorno do cartão ficam na fatura; transferência não entra.
  const loose = transactions.filter(tx => !tx.accountId && dateOf(tx) <= today
    && tx.type !== 'transferencia' && (!tx.cardId || tx.paidInvoiceMonth !== undefined));
  if (loose.length > 0 || input.unassignedCents !== 0) {
    const signed = (type: 'entrada' | 'saida') => loose.filter(tx => tx.type === type)
      .map(tx => ({ tx, cents: type === 'entrada' ? getTransactionAbsCentavos(tx) : -getTransactionAbsCentavos(tx) }));
    numbers.push(finish({ id: 'sem-conta', label: 'Lançamentos sem conta' }, input.unassignedCents,
      [part('Entradas', signed('entrada')), part('Saídas', signed('saida'))]));
  }

  const inMonth = transactions.filter(tx => dateOf(tx) >= input.month.from && dateOf(tx) <= input.month.to);
  const byCategory = (direction: 'income' | 'expense') => {
    const groups = new Map<string, SealEntry[]>();
    for (const tx of inMonth) {
      if (budgetFlowDirection(tx) !== direction) continue;
      const category = tx.category?.trim() || 'Sem categoria';
      push(groups, category, { tx, cents: budgetFlowCents(tx) });
    }
    return [...groups].map(([label, entries]) => part(label, entries)).sort((a, b) => b.cents - a.cents);
  };
  numbers.push(finish({ id: 'receitas', label: 'Receitas do mês' }, input.month.incomeCents, byCategory('income')));
  numbers.push(finish({ id: 'gastos', label: 'Gastos do mês' }, input.month.expenseCents, byCategory('expense')));

  return {
    numbers,
    transactionCount: transactions.length,
    informedAccounts: input.accounts.filter(a => a.type === 'investimento').map(a => a.name),
    invalidCount: transactions.filter(tx => getTransactionCentavos(tx) === null).length,
  };
}
