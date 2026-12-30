import { SOURCE_VALUES, transactionCreateSchema, type FinancialSource } from '../schemas/financialSchemas';
import { absCentavos, toCentavos, type Centavos, type MoneyInput } from '../types/money';
import type { CardChannel, Transaction } from '../types/transaction';
import { canonicalizeTransactionType } from '../../utils/transactionUtils';

export interface ImportOccurrence {
  /** Transitório: altera só a chave de uma linha adicional sem FITID. */
  _importOccurrence?: number;
}

export interface LedgerImportInput extends ImportOccurrence {
  description?: string;
  value_cents?: Centavos | number;
  value?: MoneyInput;
  type?: string;
  category?: string;
  date?: string;
  source?: FinancialSource;
  fitId?: string | null;
  account?: string;
  accountId?: string;
  cardId?: string;
  cardFinal?: string;
  cardHolder?: string;
  cardChannel?: CardChannel;
  tags?: string[];
  isRecurring?: boolean;
}

export interface NormalizedLedgerTransaction {
  description: string;
  descriptionLower: string;
  value_cents: Centavos;
  type: 'entrada' | 'saida' | 'transferencia';
  category: string;
  date: string;
  source: FinancialSource;
  schemaVersion: 2;
  fitId: string | null;
  account?: string;
  accountId?: string;
  cardId?: string;
  cardFinal?: string;
  cardHolder?: string;
  cardChannel?: CardChannel;
  tags: string[];
  isRecurring: boolean;
}

function isIsoDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function normalizeLedgerDescription(description: string): string {
  return description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJson).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map(key => `${JSON.stringify(key)}:${stableJson(record[key])}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

async function sha256Hex(input: string): Promise<string> {
  if (!globalThis.crypto?.subtle) {
    throw new Error('Web Crypto API indisponível para gerar hash de importação.');
  }
  const bytes = new TextEncoder().encode(input);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map(byte => byte.toString(16).padStart(2, '0'))
    .join('');
}

export function transactionImportIdentity(
  uid: string,
  tx: NormalizedLedgerTransaction,
  occurrence?: number,
): string {
  const hashInput = {
    uid,
    date: tx.date,
    description: normalizeLedgerDescription(tx.description),
    value_cents: tx.value_cents,
    type: tx.type,
    source: tx.source,
    fitId: tx.fitId ?? null,
    accountId: tx.accountId ?? null,
    account: tx.account ?? null,
    // Fatura importada direto no cartão (sem conta): a mesma compra em dois
    // cartões não é a mesma operação. Linhas com conta seguem com a chave antiga.
    ...(!tx.accountId && tx.cardId ? { cardId: tx.cardId } : {}),
    ...(!tx.fitId?.trim() && occurrence !== undefined && Number.isSafeInteger(occurrence) && occurrence > 1 ? { occurrence } : {}),
  };

  return stableJson(hashInput);
}

export async function generateTransactionImportHash(
  uid: string,
  tx: NormalizedLedgerTransaction,
  occurrence?: number,
): Promise<string> {
  return sha256Hex(transactionImportIdentity(uid, tx, occurrence));
}

export function normalizeImportTransaction(input: LedgerImportInput): NormalizedLedgerTransaction | null {
  const description = (input.description ?? '').replace(/\s+/g, ' ').trim();
  if (description.length < 2) return null;

  const rawCentavos = input.value_cents !== undefined
    ? input.value_cents
    : input.value !== undefined
      ? toCentavos(input.value)
      : null;

  if (rawCentavos === null || rawCentavos === 0) return null;

  const value_cents = absCentavos(rawCentavos);
  const date = input.date ?? '';
  if (!isIsoDate(date)) return null;

  const payload: NormalizedLedgerTransaction = {
    description,
    descriptionLower: description.toLowerCase(),
    value_cents,
    type: canonicalizeTransactionType(input.type),
    category: input.category ?? 'Outros',
    date,
    source: input.source ?? 'csv',
    schemaVersion: 2,
    fitId: input.fitId ?? null,
    tags: input.tags ?? [],
    isRecurring: input.isRecurring ?? false,
  };

  if (input.account) payload.account = input.account;
  if (input.accountId) payload.accountId = input.accountId;
  if (input.cardId) payload.cardId = input.cardId;
  // Quem comprou e como: fora da identidade da importação (reimportar não duplica).
  if (input.cardFinal) payload.cardFinal = input.cardFinal;
  if (input.cardHolder) payload.cardHolder = input.cardHolder;
  if (input.cardChannel) payload.cardChannel = input.cardChannel;

  const result = transactionCreateSchema.safeParse(payload);
  return result.success ? payload : null;
}

export function transactionToLedgerInput(tx: Partial<Transaction> & ImportOccurrence): LedgerImportInput {
  const input: LedgerImportInput = {};
  if (tx._importOccurrence !== undefined) input._importOccurrence = tx._importOccurrence;
  if (tx.description !== undefined) input.description = tx.description;
  if (tx.value_cents !== undefined) input.value_cents = tx.value_cents;
  if (tx.value !== undefined) input.value = tx.value;
  if (tx.type !== undefined) input.type = tx.type;
  if (tx.category !== undefined) input.category = tx.category;
  if (tx.date !== undefined) input.date = tx.date;
  if (tx.source !== undefined && SOURCE_VALUES.includes(tx.source as FinancialSource)) {
    input.source = tx.source as FinancialSource;
  }
  if (tx.fitId !== undefined) input.fitId = tx.fitId;
  if (tx.account !== undefined) input.account = tx.account;
  if (tx.accountId !== undefined) input.accountId = tx.accountId;
  if (tx.cardId !== undefined) input.cardId = tx.cardId;
  if (tx.cardFinal !== undefined) input.cardFinal = tx.cardFinal;
  if (tx.cardHolder !== undefined) input.cardHolder = tx.cardHolder;
  if (tx.cardChannel !== undefined) input.cardChannel = tx.cardChannel;
  if (tx.tags !== undefined) input.tags = tx.tags;
  if (tx.isRecurring !== undefined) input.isRecurring = tx.isRecurring;
  return input;
}
