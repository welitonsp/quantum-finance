// Datas e contas do fechamento do mês, iguais às da RPC reconcile_account.
import type { Account } from '../types/transaction';

/** Contas com extrato de saldo para fechar o mês. */
export const RECONCILABLE_TYPES: ReadonlySet<Account['type']> = new Set<Account['type']>(['corrente', 'poupanca']);

// A RPC usa a data de Brasília mesmo quando o aparelho está em outro fuso.
export const saoPauloDate = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });

/** Mês anterior ao de Brasília em YYYY-MM. */
export function previousMonthISO(today: Date = new Date()): string {
  const y = Number(saoPauloDate.format(today).slice(0, 4));
  const m = Number(saoPauloDate.format(today).slice(5, 7));
  return m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, '0')}`;
}
