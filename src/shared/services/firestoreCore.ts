/**
 * firestoreCore.ts — shared internals for FirestoreService domain repos.
 * NOT intended for direct import by callers outside of src/shared/services/.
 */
import { z } from 'zod';
import {
  centavosSchema,
  dateSchema,
  reconciliationSourceSchema,
  reconciliationStatusSchema,
  sourceSchema,
  transactionTypeSchema, type FinancialSource
} from '../schemas/financialSchemas';
import { type Centavos, type MoneyInput } from '../types/money';
import { computeCompetencia } from '../lib/competencia';
import type { CardChannel, ReconciliationSource, ReconciliationStatus, Transaction } from '../types/transaction';
import {
canonicalizeTransactionType
} from '../../utils/transactionUtils';

// ---------------------------------------------------------------------------
// Core helper
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Schemas
// ---------------------------------------------------------------------------

const writeCategorySchema = z.string().trim().min(1).max(80);

/** Mesmo formato que o banco aceita: <id da conta>/<arquivo>, sem "..". */
const RECEIPT_PATH_RE = /^[0-9a-f-]{36}\/(?!.*\.\.)[A-Za-z0-9._/-]+$/;

export const transactionWriteCreateSchema = z.object({
  description: z.string().trim().min(2).max(160),
  value_cents: centavosSchema,
  schemaVersion: z.literal(2),
  type: transactionTypeSchema,
  category: writeCategorySchema,
  date: dateSchema,
  source: sourceSchema,
  account: z.string().trim().min(1).max(120).optional(),
  accountId: z.string().trim().min(1).max(120).optional(),
  cardId:        z.string().trim().min(1).max(120).optional(),
  cardFinal: z.string().regex(/^\d{4}$/).optional(),
  cardHolder: z.string().trim().min(1).max(80).optional(),
  cardChannel: z.enum(['carteira_digital', 'virtual', 'cartao_senha']).optional(),
  fromAccountId: z.string().trim().min(1).max(128).optional(),
  toAccountId:   z.string().trim().min(1).max(128).optional(),
  fitId: z.string().trim().min(1).max(160).nullable().optional(),
  tags: z.array(z.string().trim().min(1).max(32)).max(20).optional(),
  isRecurring: z.boolean().optional(),
  installmentGroupId:    z.string().trim().min(1).max(128).optional(),
  installmentIndex:      z.number().int().min(1).max(999).optional(),
  installmentCount:      z.number().int().min(1).max(999).optional(),
  installmentTotalCents: centavosSchema.optional(),
  reconciliationStatus: reconciliationStatusSchema.optional(),
  reconciliationSource: reconciliationSourceSchema.optional(),
  reconciledAt: z.unknown().optional(),
  reconciledBy: z.string().trim().min(1).max(128).optional(),
  descriptionLower: z.string().trim().max(160).optional(),
  paidInvoiceMonth: z.string().regex(/^\d{4}-\d{2}$/).optional(),
  notes: z.string().max(500).optional(),
  receiptPath: z.string().max(300).regex(RECEIPT_PATH_RE).or(z.literal('')).optional(),
}).strict();

export const transactionWriteUpdateSchema = transactionWriteCreateSchema.partial()
  .extend({
    isDeleted: z.boolean().optional(),
    deletedAt: z.unknown().optional(),
    // null desfaz o vínculo do pagamento com a fatura (volta a ser só saída da conta).
    cardId: z.string().trim().min(1).max(120).nullable().optional(),
    paidInvoiceMonth: z.string().regex(/^\d{4}-\d{2}$/).nullable().optional(),
  })
  .refine(value => Object.keys(value).length > 0, 'Atualização vazia.');

export const TransferCreateDTOSchema = z.object({
  fromAccountId: z.string().min(1),
  toAccountId:   z.string().min(1),
  value_cents:   z.number().int().positive(),
  date:          z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description:   z.string().max(160).optional(),
}).strict().refine(
  d => d.fromAccountId !== d.toAccountId,
  { message: 'Origem e destino não podem ser iguais.', path: ['toAccountId'] },
);

export type TransferCreateDTO = z.infer<typeof TransferCreateDTOSchema>;

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// Public interfaces / types
// ---------------------------------------------------------------------------

export interface InstallmentGroupCreateDTO {
  description:      string;
  totalValueCents:  Centavos;
  installmentCount: number;
  date:             string;
  category:         string;
  accountId?:       string;
  cardId?:          string;
  /** Dia de fechamento do cartão (1–31). Quando presente, a competência de cada parcela é calculada corretamente. */
  closingDay?:      number;
}

export interface TransactionUpdateDTO {
  description?: string;
  value_cents?: Centavos | number;
  value?: MoneyInput;
  type?: string;
  category?: string;
  date?: string;
  account?: string;
  accountId?: string;
  /** null tira o lançamento do cartão. */
  cardId?: string | null;
  cardFinal?: string;
  cardHolder?: string;
  cardChannel?: CardChannel;
  /** null tira o pagamento da fatura (desfaz o vínculo). */
  paidInvoiceMonth?: string | null;
  isRecurring?: boolean;
  tags?: string[];
  notes?: string;
  receiptPath?: string;
  source?: FinancialSource;
  fitId?: string | null;
  isDeleted?: boolean;
  deletedAt?: unknown;
  reconciliationStatus?: ReconciliationStatus;
  reconciliationSource?: ReconciliationSource;
  reconciledAt?: unknown;
  reconciledBy?: string;
}

export type ManualTransactionCreateDTO = Partial<Transaction>;

// ---------------------------------------------------------------------------
// Private helpers
// ---------------------------------------------------------------------------

export function addMonthsToDate(dateStr: string, months: number): string {
  const parts = dateStr.split('-').map(Number);
  const y = parts[0] ?? 2000;
  const m = parts[1] ?? 1;
  const d = parts[2] ?? 1;
  const targetMonthRaw = (m - 1) + months;
  const targetYear  = y + Math.floor(targetMonthRaw / 12);
  const targetMonth = targetMonthRaw % 12; // 0-based
  const lastDay = new Date(targetYear, targetMonth + 1, 0).getDate();
  const day = Math.min(d, lastDay);
  return `${targetYear}-${String(targetMonth + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/**
 * Calcula a competência (YYYY-MM) de uma parcela considerando o dia de fechamento do cartão.
 *
 * @deprecated Delega para a fonte canônica `computeCompetencia` em
 * `shared/lib/competencia`. Mantido como alias para compatibilidade dos callers
 * existentes (installmentRepo, FirestoreService).
 */
export function resolveCompetencia(
  purchaseDateISO: string,
  closingDay: number | undefined,
  installmentIndex: number,
): string {
  return computeCompetencia(purchaseDateISO, closingDay, installmentIndex);
}

export interface InstallmentPlanItem {
  index: number;
  valueCents: Centavos;
  date: string;
  competencia: string;
  description: string;
}

/**
 * Plano puro das parcelas (fonte única para Firebase e Supabase).
 * Divisão modulo-safe: a sobra dos centavos vai para a última parcela.
 */
export function buildInstallmentPlan(data: InstallmentGroupCreateDTO): InstallmentPlanItem[] {
  if (data.installmentCount < 2 || data.installmentCount > 120) {
    throw new Error('[Firestore][createInstallmentGroupWithHistory] installmentCount deve ser entre 2 e 120.');
  }
  if (!data.description.trim()) {
    throw new Error('[Firestore][createInstallmentGroupWithHistory] Descrição obrigatória.');
  }
  const n = data.installmentCount;
  const total = Math.abs(data.totalValueCents) as Centavos;
  if (total < n) {
    throw new Error('Valor total pequeno demais: cada parcela precisa ter ao menos R$ 0,01.');
  }
  // Safe integer division: compute remainder first so (total - remainder) divides n exactly.
  const remainder = (total % n) as Centavos;
  const perInstallment = ((total - remainder) / n) as Centavos;
  const lastInstallment = (perInstallment + remainder) as Centavos;
  const plan: InstallmentPlanItem[] = [];
  for (let i = 0; i < n; i++) {
    const index = i + 1; // 1-based
    plan.push({
      index,
      valueCents: index === n ? lastInstallment : perInstallment,
      date: addMonthsToDate(data.date, i),
      competencia: resolveCompetencia(data.date, data.closingDay, i),
      description: `${data.description.trim()} (${index}/${n})`,
    });
  }
  return plan;
}

export function resolveCentavos(data: Pick<TransactionUpdateDTO, 'value' | 'value_cents'>): Centavos {
  if (data.value_cents !== undefined && Number.isSafeInteger(data.value_cents)) {
    return Math.abs(Math.round(data.value_cents)) as Centavos;
  }
  return 0 as Centavos;
}

export function buildManualCreatePayload(data: ManualTransactionCreateDTO): Record<string, unknown> {
  const rawDescription = data.description ?? '';
  const payload: Record<string, unknown> = {
    description: rawDescription,
    descriptionLower: rawDescription.trim().toLowerCase(),
    value_cents: resolveCentavos(data),
    schemaVersion: 2,
    type: canonicalizeTransactionType(data.type ?? 'saida'),
    category: data.category ?? 'Outros',
    date: data.date ?? new Date().toISOString().slice(0, 10),
    source: 'manual',
    isRecurring: data.isRecurring ?? false,
  };

  if (data.fitId !== undefined) payload['fitId'] = data.fitId;
  if (data.tags !== undefined) payload['tags'] = data.tags;
  if (data.notes !== undefined && data.notes.trim()) payload['notes'] = data.notes.trim();
  if (data.receiptPath) payload['receiptPath'] = data.receiptPath;
  if (data.account !== undefined) payload['account'] = data.account;
  if (data.accountId !== undefined) payload['accountId'] = data.accountId;
  if (data.cardId !== undefined) payload['cardId'] = data.cardId;
  if (data.paidInvoiceMonth !== undefined) payload['paidInvoiceMonth'] = data.paidInvoiceMonth;

  const parsed = transactionWriteCreateSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Transação inválida: ${parsed.error.issues.map(issue => issue.message).join('; ')}`);
  }
  return parsed.data;
}

export function normalizeUpdatePayload(data: TransactionUpdateDTO): Record<string, unknown> {
  const payload: Record<string, unknown> = {};

  if (data.description !== undefined) {
    const trimmed = data.description.trim();
    payload['description'] = trimmed;
    payload['descriptionLower'] = trimmed.toLowerCase();
  }
  if (data.value_cents !== undefined || data.value !== undefined) {
    payload['value_cents'] = resolveCentavos(data);
    payload['schemaVersion'] = 2;
  }
  if (data.type !== undefined) payload['type'] = canonicalizeTransactionType(data.type);
  if (data.category !== undefined) payload['category'] = data.category;
  if (data.date !== undefined) payload['date'] = data.date;
  if (data.source !== undefined) payload['source'] = data.source;
  if (data.account !== undefined) payload['account'] = data.account;
  if (data.accountId !== undefined) payload['accountId'] = data.accountId;
  if (data.cardId !== undefined) payload['cardId'] = data.cardId;
  if (data.cardFinal !== undefined) payload['cardFinal'] = data.cardFinal;
  if (data.cardHolder !== undefined) payload['cardHolder'] = data.cardHolder;
  if (data.cardChannel !== undefined) payload['cardChannel'] = data.cardChannel;
  if (data.paidInvoiceMonth !== undefined) payload['paidInvoiceMonth'] = data.paidInvoiceMonth;
  if (data.fitId !== undefined) payload['fitId'] = data.fitId;
  if (data.tags !== undefined) payload['tags'] = data.tags;
  if (data.isRecurring !== undefined) payload['isRecurring'] = data.isRecurring;
  if (data.notes !== undefined) payload['notes'] = data.notes.trim();
  if (data.receiptPath !== undefined) payload['receiptPath'] = data.receiptPath;
  if (data.isDeleted !== undefined) payload['isDeleted'] = data.isDeleted;
  if (data.deletedAt !== undefined) payload['deletedAt'] = data.deletedAt;
  if (data.reconciliationStatus !== undefined) payload['reconciliationStatus'] = data.reconciliationStatus;
  if (data.reconciliationSource !== undefined) payload['reconciliationSource'] = data.reconciliationSource;
  if (data.reconciledAt !== undefined) payload['reconciledAt'] = data.reconciledAt;
  if (data.reconciledBy !== undefined) payload['reconciledBy'] = data.reconciledBy;

  const parsed = transactionWriteUpdateSchema.safeParse(payload);
  if (!parsed.success) {
    throw new Error(`Atualização inválida: ${parsed.error.issues.map(issue => issue.message).join('; ')}`);
  }
  return parsed.data;
}
