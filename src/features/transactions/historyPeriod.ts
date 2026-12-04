// Período da tela de Movimentações: o mês do topo (padrão), um ano inteiro,
// um intervalo de/até ou tudo. Função pura, sem I/O.
import type { Transaction } from '../../shared/types/transaction';

export type HistoryPeriod =
  | { kind: 'month' }
  | { kind: 'year'; year: number }
  | { kind: 'range'; from: string; to: string }
  | { kind: 'all' };

const ISO_DATE = /^\d{4}-\d{2}-\d{2}/;

/** Limites inclusivos (YYYY-MM-DD) do período; null quando não há limite ou o intervalo é inválido. */
export function periodBounds(period: HistoryPeriod): { from: string | null; to: string | null } | null {
  switch (period.kind) {
    case 'year':  return { from: `${period.year}-01-01`, to: `${period.year}-12-31` };
    case 'all':   return { from: null, to: null };
    case 'range': {
      const from = period.from || null;
      const to   = period.to || null;
      if (from && to && from > to) return null;
      return { from, to };
    }
    default:      return null;
  }
}

/** Filtra os lançamentos já carregados pelo período (o mês do topo não passa por aqui). */
export function filterTransactionsByPeriod(transactions: Transaction[], period: HistoryPeriod): Transaction[] {
  const bounds = periodBounds(period);
  if (!bounds) return [];
  const { from, to } = bounds;
  return transactions.filter(tx => {
    const date = typeof tx.date === 'string' && ISO_DATE.test(tx.date) ? tx.date.slice(0, 10) : null;
    if (!date) return false;
    return (from === null || date >= from) && (to === null || date <= to);
  });
}
