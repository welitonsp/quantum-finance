import type { Transaction } from '../../shared/types/transaction';
import { budgetFlowDirection, getTransactionCentavos } from '../../utils/transactionUtils';

export interface SimulationHistoryStats {
  receitaMensalCents: number;
  despesaFixaCents: number;
  mediaVariavelCents: number;
  desvioVariavelCents: number;
  receitaTotalCents: number;
  despesaTotalCents: number;
}

export type SimulationHistory =
  | { status: 'empty' | 'unavailable'; stats: null }
  | { status: 'ready'; stats: SimulationHistoryStats };

export const INVALID_SIMULATION_HISTORY_NOTICE =
  'Simulação pausada. Há lançamento de mês encerrado sem valor monetário válido. Confira Movimentações.';

export function transactionMonthKey(tx: Transaction): string | null {
  const rawDate = tx.date ?? (tx as Transaction & { createdAt?: string }).createdAt ?? '';
  if (typeof rawDate === 'string') {
    const match = rawDate.match(/^(\d{4})-(\d{2})/);
    if (match) return `${match[1]}-${match[2]}`;
  }
  const date = new Date(rawDate);
  if (Number.isNaN(date.getTime())) return null;
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

export function localMonthKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** Shared historical inputs, not the commitment-aware model itself. */
export function buildSimulationHistory(
  transactions: Transaction[],
  currentMonthKey: string,
): SimulationHistory {
  const byMonth: Record<string, { r: number; d: number }> = {};
  for (const tx of transactions) {
    const key = transactionMonthKey(tx);
    if (!key || key >= currentMonthKey) continue;
    const direction = budgetFlowDirection(tx);
    if (direction === null) continue;
    // Do not silently omit a relevant record or treat an unavailable amount as zero.
    const amount = readSimulationAmount(tx);
    if (amount === null) return { status: 'unavailable', stats: null };
    const month = byMonth[key] ?? (byMonth[key] = { r: 0, d: 0 });
    if (direction === 'income') month.r += amount;
    else month.d += amount;
  }

  const months = Object.values(byMonth);
  if (!months.some(m => m.r > 0 || m.d > 0)) return { status: 'empty', stats: null };
  const n = months.length;
  const avgReceita = Math.round(months.reduce((s, m) => s + m.r, 0) / n);
  const avgDespesa = Math.round(months.reduce((s, m) => s + m.d, 0) / n);
  const variance = months.reduce((s, m) => s + Math.pow(m.d - avgDespesa, 2), 0) / n;
  const stddev = Math.round(Math.sqrt(variance));
  const fixed = Math.round(avgDespesa * 0.65);

  return {
    status: 'ready',
    stats: {
      receitaMensalCents: avgReceita,
      despesaFixaCents: fixed,
      mediaVariavelCents: avgDespesa - fixed,
      desvioVariavelCents: Math.max(stddev, Math.round(avgDespesa * 0.08)),
      receitaTotalCents: avgReceita,
      despesaTotalCents: avgDespesa,
    },
  };
}

function readSimulationAmount(tx: Transaction): number | null {
  try {
    const cents = getTransactionCentavos(tx);
    return cents !== null && Number.isSafeInteger(cents) ? Math.abs(cents) : null;
  } catch {
    // Legacy conversion can reject invalid or out-of-range amounts.
    return null;
  }
}
