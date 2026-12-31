import { transactionCreateSchema } from '../../../shared/schemas/financialSchemas';
import { toCentavos, type Centavos } from '../../../shared/types/money';
import { FirestoreService } from '../../../shared/services/FirestoreService';
import type { Transaction } from '../../../shared/types/transaction';
import type { ParsedTransaction, ImportResult } from './importTypes';
import { buildReconciliationHistoryDelta } from './importHelpers';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';

/** O lançamento já gravado traz campos do banco (datas de criação, parcela, notas) que
 *  o cadastro de um novo recusa. Para conferir, ficam só os que a importação conhece. */
const IMPORT_FIELDS = new Set(
  Object.keys(transactionCreateSchema.shape)
    .filter(key => !['id', 'uid', 'createdAt', 'updatedAt'].includes(key) && !key.startsWith('reconcil')),
);
const importFields = (tx: object): Record<string, unknown> =>
  Object.fromEntries(Object.entries(tx).filter(([key]) => IMPORT_FIELDS.has(key)));

const sameValue = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

/** Só o que mudou: conciliar não regrava por cima o que já está no lançamento. */
function changedOnly(data: Partial<Transaction>, before: Transaction | undefined): Partial<Transaction> {
  if (!before) return data;
  return Object.fromEntries(
    Object.entries(data).filter(([key, value]) => key !== 'schemaVersion' && !sameValue(value, before[key as keyof Transaction])),
  );
}

const isReconciledRow = (tx: ParsedTransaction): boolean =>
  tx._reconciled === true && !!tx.id && !tx.id.startsWith('__temp_');

/** Duas linhas do arquivo conciliadas com o mesmo lançamento: uma delas sumiria. */
export function hasRepeatedReconciliation(rows: readonly ParsedTransaction[]): boolean {
  const ids = rows.filter(isReconciledRow).map(tx => tx.id);
  return new Set(ids).size !== ids.length;
}

export async function processResolvedImportBatch(
  uid: string | undefined,
  selectedTxs: ParsedTransaction[],
  onImportTransactions: (txs: ParsedTransaction[]) => Promise<ImportResult | void>,
  existingTransactions: Transaction[] = [],
): Promise<{
  added:           number;
  reconciledCount: number;
  invalidCount:    number;
  duplicates:      number | undefined;
  validCount:      number;
}> {
  const toImport: Array<Partial<Transaction> & Pick<ParsedTransaction, '_importOccurrence'>> = [];
  const toUpdate: Array<{ id: string; data: Partial<Transaction>; before: Transaction | undefined }> = [];
  const existingTransactionById = new Map(existingTransactions.map(tx => [tx.id, tx]));
  let invalidCount = 0;
  if (uid && hasRepeatedReconciliation(selectedTxs)) {
    throw new Error('Duas linhas do arquivo foram conciliadas com o mesmo lançamento.');
  }

  for (const tx of selectedTxs) {
    const {
      id: previewId,
      value: legacyValue,
      _selected,
      _aiCategorized,
      _bankCategory,
      _reconciled,
      _importOccurrence,
      _mergedWith,
      ...rawTx
    } = tx;
    void _reconciled;
    void _selected;
    void _aiCategorized;
    void _bankCategory;
    void _mergedWith;

    const reconciles = !!uid && isReconciledRow(tx);
    const cleanTx = {
      ...(reconciles ? importFields(rawTx) : rawTx),
      value_cents:   rawTx.value_cents ?? toCentavos(legacyValue ?? 0),
      schemaVersion: 2,
      source:        rawTx.source ?? 'csv',
    };

    const zodResult = transactionCreateSchema.safeParse(cleanTx);
    if (!zodResult.success) {
      invalidCount++;
      logSanitizedFirebaseError('transaction_import', new Error('schema_validation_failed'));
      continue;
    }

    const parsedData = zodResult.data;
    const validData: Partial<Transaction> = {
      description:   parsedData.description,
      value_cents:   parsedData.value_cents as Centavos,
      type:          parsedData.type,
      category:      parsedData.category,
      date:          parsedData.date,
      source:        parsedData.source,
      schemaVersion: 2,
    };
    if (parsedData.account     !== undefined) validData.account     = parsedData.account;
    if (parsedData.accountId   !== undefined) validData.accountId   = parsedData.accountId;
    if (parsedData.cardId      !== undefined) validData.cardId      = parsedData.cardId;
    if (parsedData.cardFinal   !== undefined) validData.cardFinal   = parsedData.cardFinal;
    if (parsedData.cardHolder  !== undefined) validData.cardHolder  = parsedData.cardHolder;
    if (parsedData.cardChannel !== undefined) validData.cardChannel = parsedData.cardChannel;
    if (parsedData.paidInvoiceMonth !== undefined) validData.paidInvoiceMonth = parsedData.paidInvoiceMonth;
    if (parsedData.fitId       !== undefined) validData.fitId       = parsedData.fitId;
    if (parsedData.tags        !== undefined) validData.tags        = parsedData.tags;
    if (parsedData.isRecurring !== undefined) validData.isRecurring = parsedData.isRecurring;

    // Conciliado com um lançamento já gravado: atualiza no lugar, sem criar outro.
    if (reconciles) {
      const before = existingTransactionById.get(previewId);
      toUpdate.push({
        id: previewId,
        data: {
          ...changedOnly(validData, before),
          reconciliationStatus: 'reconciled',
          reconciliationSource: 'import',
          reconciledAt: new Date().toISOString(),
          reconciledBy: uid,
        },
        before,
      });
    } else {
      toImport.push(_importOccurrence === undefined ? validData : { ...validData, _importOccurrence });
    }
  }

  for (const { id, data, before } of toUpdate) {
    if (!uid) continue;
    const historyDelta = buildReconciliationHistoryDelta(before, data);
    await FirestoreService.updateTransactionWithHistory(uid, id, data, {
      before:       historyDelta.before ?? {},
      after:        historyDelta.after  ?? {},
      changedFields: historyDelta.changedFields,
      origin:       'reconcile',
      ...(data.value_cents !== undefined ? { amount_cents: data.value_cents as number } : {}),
      ...(data.category    !== undefined ? { category:     data.category              } : {}),
    });
  }

  let added      = 0;
  let duplicates: number | undefined;
  if (toImport.length > 0) {
    const result = await onImportTransactions(toImport as ParsedTransaction[]);
    if (typeof result?.added !== 'number') {
      throw new Error('A importação não recebeu confirmação da gravação.');
    }
    added = result.added;
    duplicates = result.duplicates;
  }

  return {
    added,
    reconciledCount: toUpdate.length,
    invalidCount,
    duplicates,
    validCount: toUpdate.length + toImport.length,
  };
}
