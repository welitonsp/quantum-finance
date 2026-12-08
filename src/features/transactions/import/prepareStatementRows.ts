import {
  generateTransactionImportHash, normalizeImportTransaction, transactionImportIdentity, transactionToLedgerInput,
} from '../../../shared/services/LedgerService';
import type { Transaction } from '../../../shared/types/transaction';
import { NEW_IMPORT_ACCOUNT } from '../../../shared/lib/ofxStatementBalance';
import { buildImportDedupeFingerprint, scopeImportHistory } from './importConstants';
import type { ParsedTransaction } from './importTypes';

/** Repetições no arquivo não provam que são a mesma operação, nem operações distintas. */
export async function prepareStatementRows(
  parsed: readonly ParsedTransaction[],
  history: readonly Transaction[],
  accountId: string,
  uid: string | undefined,
): Promise<{ fresh: ParsedTransaction[]; duplicates: number; repeatedIds: Set<string> }> {
  const historyForAccount = scopeImportHistory(history, accountId, true);
  const storedHashes = new Set(historyForAccount.map(tx => tx.importHash).filter(Boolean));
  const occurrences = new Map<string, number>();
  const firstIds = new Map<string, string>();
  const repeatedIds = new Set<string>();
  const matchedExtras = new Set<string>();
  // As ocorrências são numeradas antes de filtrar ou selecionar linhas.
  const rows = await Promise.all(parsed.map(async tx => {
    const fingerprint = buildImportDedupeFingerprint(tx);
    const input = transactionToLedgerInput({
      ...tx,
      ...(accountId && accountId !== NEW_IMPORT_ACCOUNT ? { accountId } : {}),
    });
    const payload = normalizeImportTransaction(input);
    if (!payload || payload.fitId?.trim()) return { tx, fingerprint, extraFound: false };
    const key = transactionImportIdentity('', payload);
    const occurrence = (occurrences.get(key) ?? 0) + 1;
    occurrences.set(key, occurrence);
    if (occurrence === 1) {
      firstIds.set(key, tx.id);
      return { tx, fingerprint, extraFound: false };
    }
    repeatedIds.add(firstIds.get(key)!);
    repeatedIds.add(tx.id);
    const hash = uid && storedHashes.size ? await generateTransactionImportHash(uid, payload, occurrence) : undefined;
    const extraFound = !!hash && storedHashes.has(hash);
    if (extraFound) matchedExtras.add(hash);
    return { tx: { ...tx, _importOccurrence: occurrence }, fingerprint, extraFound };
  }));
  const seen = new Set(historyForAccount
    .filter(tx => !tx.importHash || !matchedExtras.has(tx.importHash))
    .map(buildImportDedupeFingerprint));
  let duplicates = 0;
  const fresh: ParsedTransaction[] = [];
  for (const { tx, fingerprint, extraFound } of rows) {
    if (extraFound || (!tx._importOccurrence && seen.has(fingerprint))) {
      duplicates++;
      continue;
    }
    if (!tx._importOccurrence) seen.add(fingerprint);
    fresh.push(tx);
  }
  return { fresh, duplicates, repeatedIds };
}
