import type { Account } from '../../shared/types/transaction';
import { fromCentavos } from '../../shared/types/money';

const ASSET_TYPES = new Set<Account['type']>(['corrente', 'poupanca', 'investimento']);
const LIABILITY_TYPES = new Set<Account['type']>(['cartao', 'divida']);

export interface AccountsNetWorth {
  /** Em reais (para formatCurrency). */
  totalAtivos: number;
  totalPassivos: number;
  patrimonioLiquido: number;
  /** Faturas + dívidas somadas ao passivo das contas, em centavos. */
  passivosExtrasCents: number;
}

/**
 * Patrimônio da tela Contas, somado em centavos inteiros.
 * Passivo = contas do tipo cartão/dívida (valor absoluto) + faturas abertas
 * dos cartões + saldo restante das dívidas ativas. Valores negativos de
 * fatura/dívida (dado inconsistente) não reduzem o passivo.
 */
export function computeAccountsNetWorth(
  accounts: readonly Pick<Account, 'type' | 'balance'>[],
  cardInvoiceCents = 0,
  debtsRemainingCents = 0,
): AccountsNetWorth {
  let ativos = 0;
  let passivos = 0;
  for (const acc of accounts) {
    const cents = acc.balance ?? 0;
    if (ASSET_TYPES.has(acc.type)) ativos += cents;
    else if (LIABILITY_TYPES.has(acc.type)) passivos += Math.abs(cents);
  }
  const extras = Math.max(0, cardInvoiceCents) + Math.max(0, debtsRemainingCents);
  passivos += extras;
  return {
    totalAtivos: fromCentavos(ativos),
    totalPassivos: fromCentavos(passivos),
    patrimonioLiquido: fromCentavos(ativos - passivos),
    passivosExtrasCents: extras,
  };
}
