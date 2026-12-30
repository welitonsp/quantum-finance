// Parcela nova da fatura herda a categoria da parcela anterior da mesma compra. Puro.
import type { Transaction } from '../../../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense } from '../../../utils/transactionUtils';
import { addDays } from './cardStatementImport';
import type { ParsedTransaction } from './importTypes';

/** Categorias que só dizem "ainda sem classificação": não valem como exemplo. */
const UNCLASSIFIED = new Set(['', 'Importado', 'Diversos', 'Outros']);
/** A parcela anterior cai no mês anterior, no mesmo dia quando ele existe. */
const PREVIOUS_INSTALLMENT_DAYS = 35;

function installmentOf(description: string | undefined) {
  const match = /^(.+?)\s*(\d{1,2})\/(\d{1,2})$/.exec((description ?? '').trim());
  if (!match) return null;
  const index = Number(match[2]);
  const count = Number(match[3]);
  if (index < 1 || count < 2 || index > count) return null;
  return { store: match[1]!.replace(/\s+/g, ' ').toLowerCase(), index, count };
}

/** Período do cartão onde estão as parcelas anteriores; null quando não há parcela a procurar. */
export function earlierInstallmentPeriod(
  rows: readonly ParsedTransaction[],
): { cardId: string; start: string; end: string } | null {
  const pending = rows.filter(tx => tx.cardId && isExpense(tx.type) && (installmentOf(tx.description)?.index ?? 0) > 1);
  const cardId = pending[0]?.cardId;
  const dates = pending.map(tx => String(tx.date ?? '').slice(0, 10)).filter(Boolean).sort();
  if (!cardId || !dates.length) return null;
  return { cardId, start: addDays(dates[0]!, -PREVIOUS_INSTALLMENT_DAYS), end: dates[dates.length - 1]! };
}

/**
 * Categoria da parcela anterior mais próxima da mesma compra: mesmo cartão, loja,
 * número de parcelas e valor (a divisão pode deixar centavos de diferença). Se duas
 * compras iguais têm categorias diferentes, não adivinha.
 */
export function categoryFromEarlierInstallment(
  tx: ParsedTransaction,
  history: readonly Transaction[],
): string | undefined {
  const current = installmentOf(tx.description);
  if (!current || current.index < 2 || !tx.cardId || !isExpense(tx.type)) return undefined;
  const cents = getTransactionAbsCentavos(tx);
  let nearest = 0;
  let found = new Set<string>();
  for (const row of history) {
    if (row.cardId !== tx.cardId || row.isDeleted || row.deletedAt || !isExpense(row.type)) continue;
    if (UNCLASSIFIED.has(row.category ?? '')) continue;
    const other = installmentOf(row.description);
    if (!other || other.store !== current.store || other.count !== current.count) continue;
    if (other.index >= current.index || other.index < nearest) continue;
    if (Math.abs(getTransactionAbsCentavos(row) - cents) >= current.count) continue;
    if (other.index > nearest) { nearest = other.index; found = new Set(); }
    found.add(row.category!);
  }
  return found.size === 1 ? [...found][0] : undefined;
}
