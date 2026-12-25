// Contas que ainda precisam de conferência do mês com o extrato.
import type { Account } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import { RECONCILABLE_TYPES } from '../../../shared/lib/reconciliationMonth';

export interface AccountToClose {
  account: Account;
  /** null = não conferida; valor = conferida, mas sem bater com o extrato. */
  differenceCents: Centavos | null;
}

export function accountsToClose(
  accounts: readonly Account[],
  done: ReadonlyMap<string, Centavos>,
  month: string,
): AccountToClose[] {
  return accounts
    // Conta aberta depois do mês não tem o que conferir nele.
    .filter(a => RECONCILABLE_TYPES.has(a.type) && a.openingDate && a.openingDate.slice(0, 7) <= month)
    .map(account => ({ account, differenceCents: done.get(account.id) ?? null }))
    .filter(row => row.differenceCents !== 0);
}
