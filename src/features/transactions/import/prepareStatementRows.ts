import {
  normalizeImportTransaction, transactionImportIdentity, transactionToLedgerInput,
} from '../../../shared/services/LedgerService';
import type { Transaction } from '../../../shared/types/transaction';
import { NEW_IMPORT_ACCOUNT } from '../../../shared/lib/ofxStatementBalance';
import { buildImportDedupeFingerprint, scopeImportHistory } from './importConstants';
import type { ParsedTransaction } from './importTypes';

/** Repetições no arquivo não provam que são a mesma operação, nem operações distintas. */
export function overlapFingerprint(tx: ParsedTransaction | Transaction): string {
  // CSV, OFX e PDF podem representar o mesmo movimento sem compartilhar
  // identificador. O cruzamento só gera revisão, nunca prova de identidade.
  const source = tx.source === 'csv' || tx.source === 'ofx' || tx.source === 'pdf' ? undefined : tx.source;
  const { fitId: _fitId, source: _source, ...details } = tx;
  return buildImportDedupeFingerprint(source ? { ...details, source } : details);
}

/** Um FITID conhecido de outra conta ou de outra origem não prova conflito. */
export function hasConflictingOFXHistory(
  parsed: readonly ParsedTransaction[],
  history: readonly Transaction[],
  accountId: string,
): boolean {
  if (!accountId) return false;
  const signatures = new Map<string, Set<string>>();
  const signature = (row: Transaction | ParsedTransaction) =>
    `${(row.date ?? '').slice(0, 10)}|${buildImportDedupeFingerprint(row)}`;

  for (const row of scopeImportHistory(history, accountId, true)) {
    const fitId = row.fitId?.trim();
    if (row.source !== 'ofx' || !fitId) continue;
    const known = signatures.get(fitId) ?? new Set<string>();
    known.add(signature(row));
    signatures.set(fitId, known);
  }
  return parsed.some(row => {
    const fitId = row.fitId?.trim();
    if (row.source !== 'ofx' || !fitId) return false;
    const known = signatures.get(fitId);
    return !!known && (known.size !== 1 || !known.has(signature(row)));
  });
}

export function prepareStatementRows(
  parsed: readonly ParsedTransaction[],
  history: readonly Transaction[],
  accountId: string,
): { fresh: ParsedTransaction[]; duplicates: number; repeatedIds: Set<string>; overlaps: ParsedTransaction[] } {
  const historyForAccount = scopeImportHistory(history, accountId, true);
  const sameId = new Set(historyForAccount.filter(tx => tx.fitId?.trim()).map(buildImportDedupeFingerprint));
  const historyDetails = new Set(historyForAccount.filter(tx => tx.source !== 'manual').map(overlapFingerprint));
  const historyWithoutId = new Set(historyForAccount.filter(tx => tx.source !== 'manual' && !tx.fitId?.trim()).map(overlapFingerprint));
  const overlaps: ParsedTransaction[] = [];
  const fresh: ParsedTransaction[] = [];
  let duplicates = 0;
  const occurrences = new Map<string, number>();
  const firstIds = new Map<string, string>();
  const repeatedIds = new Set<string>();
  for (const tx of parsed) {
    const fingerprint = buildImportDedupeFingerprint(tx);
    const hasId = !!tx.fitId?.trim();
    if (hasId && sameId.has(fingerprint)) {
      duplicates++;
      continue;
    }
    if ((hasId ? historyWithoutId : historyDetails).has(overlapFingerprint(tx))) {
      overlaps.push(tx);
      continue;
    }
    if (hasId) {
      sameId.add(fingerprint);
      fresh.push(tx);
      continue;
    }
    const payload = normalizeImportTransaction(transactionToLedgerInput({
      ...tx,
      ...(accountId && accountId !== NEW_IMPORT_ACCOUNT && !accountId.startsWith('card:') ? { accountId } : {}),
    }));
    if (!payload) {
      fresh.push(tx);
      continue;
    }
    const key = transactionImportIdentity('', payload);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    if (occurrence === 1) {
      firstIds.set(key, tx.id);
      fresh.push(tx);
    } else {
      repeatedIds.add(firstIds.get(key)!);
      repeatedIds.add(tx.id);
      fresh.push({ ...tx, _importOccurrence: occurrence });
    }
  }
  return { fresh, duplicates, repeatedIds, overlaps };
}

export type StatementReview = ReturnType<typeof prepareStatementRows>;

/**
 * Lançamentos do arquivo que a pessoa já tinha excluído. Eles não voltam
 * sozinhos (quem apagou uma repetição não quer vê-la de novo), mas também não
 * ficam travados: a tela pergunta e usa `without` ou `restoring`.
 */
export function reviewStatementWithDeleted(
  parsed: readonly ParsedTransaction[],
  history: readonly Transaction[],
  accountId: string,
): { deletedBefore: ParsedTransaction[]; without: StatementReview; restoring: StatementReview } {
  const isDeleted = (tx: Transaction) => tx.isDeleted === true || Boolean(tx.deletedAt);
  const without = prepareStatementRows(parsed, history, accountId);
  if (!history.some(isDeleted)) return { deletedBefore: [], without, restoring: without };

  const restoring = prepareStatementRows(parsed, history.filter(tx => !isDeleted(tx)), accountId);
  const deletedFitIds = new Set(
    scopeImportHistory(history, accountId, true)
      .filter(tx => isDeleted(tx) && tx.source === 'ofx' && tx.fitId?.trim())
      .map(tx => tx.fitId!.trim()),
  );
  const freshIds = new Set(without.fresh.map(tx => tx.id));
  // Editado antes de ser excluído: o identificador do banco ainda reconhece.
  const deletedBefore = restoring.fresh.filter(tx =>
    !freshIds.has(tx.id) || (tx.source === 'ofx' && deletedFitIds.has(tx.fitId?.trim() ?? '')));
  const deletedIds = new Set(deletedBefore.map(tx => tx.id));
  const fresh = without.fresh.filter(tx => !deletedIds.has(tx.id));
  return {
    deletedBefore,
    without: { ...without, fresh, duplicates: without.duplicates + (without.fresh.length - fresh.length) },
    restoring,
  };
}
