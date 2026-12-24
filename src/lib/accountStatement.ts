/**
 * accountStatement.ts — Extrato de uma conta, com saldo no fim de cada dia.
 * Motor puro, sem React e sem I/O. Centavos inteiros.
 *
 * Usa a mesma regra do saldo da conta no banco (função cash_position):
 *   - entrada na conta soma; saída na conta subtrai;
 *   - compra no cartão (saída com cartão e sem mês de fatura) não sai da conta;
 *   - estorno no cartão (entrada com cartão) abate a fatura, não entra na conta;
 *   - pagamento de fatura (saída com cartão e mês de fatura) sai da conta;
 *   - transferência soma na conta de destino e subtrai na de origem;
 *   - só contam lançamentos depois da data de abertura.
 *
 * O saldo de cada dia é calculado para trás a partir do saldo de hoje que o
 * servidor informou, então basta ter carregado os lançamentos recentes.
 * Lançamentos com data futura aparecem como previstos, somados a partir de hoje.
 */
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos } from '../utils/transactionUtils';

export type AccountMoveKind = 'entrada' | 'saida' | 'fatura' | 'transferencia-entrada' | 'transferencia-saida';

export interface AccountMove { tx: Transaction; kind: AccountMoveKind; deltaCents: number }

export interface AccountStatementDay {
  date: string;
  moves: AccountMove[];
  /** Saldo da conta no fim do dia. */
  endBalanceCents: Centavos;
  /** Data depois de hoje: lançamento previsto, ainda não aconteceu. */
  future: boolean;
}

export interface AccountStatementInput {
  accountId: string;
  /** Saldo de hoje, em centavos (o mesmo que a tela Contas mostra). */
  todayBalanceCents: number;
  openingBalanceCents?: number;
  /** YYYY-MM-DD. Lançamentos nesta data ou antes não entram no saldo. */
  openingDate?: string;
  transactions: readonly Transaction[];
  todayISO: string;
}

export interface AccountStatement {
  /** Dias com movimento, mais recentes primeiro. */
  days: AccountStatementDay[];
  /**
   * Abertura + tudo até hoje. Quando o histórico está completo deve bater com
   * o saldo de hoje; se não bater, faltam lançamentos carregados.
   */
  rebuiltTodayCents: number | null;
}

const isActive = (tx: Transaction) => tx.isDeleted !== true && !tx.deletedAt;

/** Como um lançamento mexe nesta conta, ou null quando não mexe. */
export function accountMove(tx: Transaction, accountId: string): AccountMove | null {
  if (!isActive(tx)) return null;
  const v = getTransactionAbsCentavos(tx);
  if (tx.type === 'transferencia') {
    if (tx.toAccountId === accountId && tx.fromAccountId !== accountId) return { tx, kind: 'transferencia-entrada', deltaCents: v };
    if (tx.fromAccountId === accountId && tx.toAccountId !== accountId) return { tx, kind: 'transferencia-saida', deltaCents: -v };
    return null;
  }
  if (tx.accountId !== accountId) return null;
  // Compra ou estorno no cartão: entra na fatura, não na conta.
  if (tx.cardId && tx.paidInvoiceMonth === undefined) return null;
  if (tx.type === 'entrada') return { tx, kind: 'entrada', deltaCents: v };
  if (tx.type === 'saida') {
    return { tx, kind: tx.cardId ? 'fatura' : 'saida', deltaCents: -v };
  }
  return null;
}

export function buildAccountStatement(input: AccountStatementInput): AccountStatement {
  const today = input.todayISO.slice(0, 10);
  const byDate = new Map<string, AccountMove[]>();
  for (const tx of input.transactions) {
    const date = String(tx.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    if (input.openingDate && date <= input.openingDate) continue;
    const move = accountMove(tx, input.accountId);
    if (!move) continue;
    const list = byDate.get(date) ?? [];
    list.push(move);
    byDate.set(date, list);
  }

  const dates = [...byDate.keys()].sort();
  const days: AccountStatementDay[] = [];

  // Até hoje: para trás a partir do saldo de hoje.
  let balance = input.todayBalanceCents;
  for (const date of dates.filter(d => d <= today).reverse()) {
    const moves = byDate.get(date)!;
    days.push({ date, moves, endBalanceCents: balance as Centavos, future: false });
    balance -= moves.reduce((sum, m) => sum + m.deltaCents, 0);
  }
  const rebuiltTodayCents = input.openingBalanceCents === undefined
    ? null
    : input.openingBalanceCents + (input.todayBalanceCents - balance);

  // Depois de hoje: para frente, como previsão.
  let ahead = input.todayBalanceCents;
  const futureDays: AccountStatementDay[] = [];
  for (const date of dates.filter(d => d > today)) {
    const moves = byDate.get(date)!;
    ahead += moves.reduce((sum, m) => sum + m.deltaCents, 0);
    futureDays.push({ date, moves, endBalanceCents: ahead as Centavos, future: true });
  }

  return { days: [...futureDays.reverse(), ...days], rebuiltTodayCents };
}
