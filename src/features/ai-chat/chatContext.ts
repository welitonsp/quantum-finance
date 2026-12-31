import { fromCentavos } from '../../shared/types/money';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import type { Transaction, ModuleBalances } from '../../shared/types/transaction';

export interface CitationTransaction {
  id:          string;
  description: string;
  category:    string;
  date:        string;
  valueBRL:    string;
  type:        string;
}

function fmtBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function isExpenseTx(tx: Transaction): boolean {
  return tx.type === 'saida' || tx.type === 'despesa';
}

/**
 * Picks the top transactions that are most relevant to the user's query.
 * Priority: matches any word from the query in description or category,
 * then fallback to most recent.
 */
export function pickCitations(
  userText: string,
  txs: Transaction[],
  limit = 5
): CitationTransaction[] {
  const words = userText
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w.length >= 3);

  const scored = txs.map(tx => {
    const hay = `${tx.description ?? ''} ${tx.category ?? ''}`.toLowerCase();
    const score = words.filter(w => hay.includes(w)).length;
    return { tx, score };
  });

  const sorted = scored
    .sort((a, b) => b.score - a.score || (b.tx.date ?? '').localeCompare(a.tx.date ?? ''))
    .slice(0, limit)
    .map(({ tx }) => ({
      id:          tx.id ?? '',
      description: tx.description ?? '—',
      category:    tx.category ?? 'Outros',
      date:        tx.date ?? '',
      valueBRL:    fmtBRL(getTransactionAbsCentavos(tx)),
      type:        tx.type ?? 'saida',
    }));

  return sorted;
}

/** Returns context-aware suggested questions. */
export function getSuggestedQuestions(
  transactions: Transaction[],
  balances: Partial<ModuleBalances> | null
): string[] {
  const suggestions: string[] = [];

  // Check if spending is up (expenses > income in current context)
  const saldo    = balances?.geral?.saldo    ?? 0;
  const receitas = balances?.geral?.receitas ?? 0;
  const despesas = balances?.geral?.despesas ?? 0;

  const hasDebts = transactions.some(tx =>
    tx.category?.toLowerCase().includes('dívida') ||
    tx.category?.toLowerCase().includes('emprestimo') ||
    tx.category?.toLowerCase().includes('financiamento')
  );

  const spendingUp = despesas > receitas * 0.8;
  const lowBalance = saldo < fromCentavos(
    transactions.filter(isExpenseTx).reduce((s, tx) => s + getTransactionAbsCentavos(tx), 0) / Math.max(transactions.length, 1) * 10
  );

  if (hasDebts) {
    suggestions.push('Como quitar minhas dívidas mais rápido?');
  }
  if (spendingUp) {
    suggestions.push('Por que meus gastos aumentaram?');
  }
  if (lowBalance && !spendingUp) {
    suggestions.push('Como aumentar minha reserva de emergência?');
  }

  suggestions.push('Qual minha saúde financeira?');
  suggestions.push('Onde posso economizar?');

  return suggestions.slice(0, 4);
}
