import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { Centavos } from '../../shared/types/money';
import { centsFromBigint } from '../../hooks/supabase/useAccountsSupabase';
import { notifyLocalChange, tableChannelName } from '../../hooks/supabase/useSupabaseTable';

/**
 * Dívidas · lote C — histórico de pagamentos (tabela public.debt_payments).
 * Gravar é só pelas funções do banco: register_debt_payment abate e guarda o
 * histórico na mesma transação; undo_debt_payment devolve o que foi tirado e
 * exclui o lançamento, se ele nasceu do próprio pagamento em Contas a pagar.
 */

export type DebtPaymentSource = 'manual' | 'extrato' | 'cartao' | 'contracheque';

export const DEBT_PAYMENT_SOURCE_LABELS: Record<DebtPaymentSource, string> = {
  manual: 'À mão',
  extrato: 'Extrato',
  cartao: 'Fatura do cartão',
  contracheque: 'Contracheque',
};

export interface DebtPayment {
  id: string;
  debtId: string;
  amountCents: Centavos;
  appliedCents: Centavos;
  countsInstallment: boolean;
  installmentApplied: boolean;
  paidOn: string;
  source: DebtPaymentSource;
  transactionId: string | null;
  note: string;
  createdAt: string;
  undoneAt: string | null;
}

export interface DebtPaymentRow {
  id: string;
  debt_id: string;
  amount_cents: number | string | null;
  applied_cents: number | string | null;
  counts_installment: boolean | null;
  installment_applied: boolean | null;
  paid_on: string | null;
  source: string | null;
  transaction_id: string | null;
  note: string | null;
  created_at: string | null;
  undone_at: string | null;
}

export interface DebtPaymentResult {
  paymentId: string;
  appliedCents: Centavos;
  remainingCents: Centavos;
  paidInstallments: number;
  active: boolean;
}

export interface RegisterDebtPaymentInput {
  debtId: string;
  amountCents: Centavos;
  countsInstallment: boolean;
  paidOn: string;
  source: DebtPaymentSource;
  transactionId?: string | null;
  note?: string;
}

export type DebtPaymentErrorCode = 'closed' | 'duplicate' | 'not_found' | 'already_undone' | 'final_installment_short' | 'already_registered' | 'unknown';

export class DebtPaymentError extends Error {
  readonly code: DebtPaymentErrorCode;
  constructor(code: DebtPaymentErrorCode, message: string) {
    super(message);
    this.name = 'DebtPaymentError';
    this.code = code;
  }
}

const SOURCES: ReadonlySet<string> = new Set(['manual', 'extrato', 'cartao', 'contracheque']);

export function mapDebtPaymentRow(row: DebtPaymentRow): DebtPayment {
  return {
    id: row.id,
    debtId: row.debt_id,
    amountCents: centsFromBigint(row.amount_cents),
    appliedCents: centsFromBigint(row.applied_cents),
    countsInstallment: row.counts_installment === true,
    installmentApplied: row.installment_applied === true,
    paidOn: row.paid_on ?? '',
    source: SOURCES.has(row.source ?? '') ? (row.source as DebtPaymentSource) : 'manual',
    transactionId: row.transaction_id ?? null,
    note: row.note ?? '',
    createdAt: row.created_at ?? '',
    undoneAt: row.undone_at ?? null,
  };
}

interface RpcError { code?: string; details?: string | null; message?: string }

/** Erro do banco → motivo legível, sem repassar texto cru. */
export function debtPaymentErrorFrom(error: unknown): DebtPaymentError {
  const e = (error ?? {}) as RpcError;
  if (e.code === '23505') return new DebtPaymentError('duplicate', 'Esse lançamento já abateu uma dívida.');
  if (e.code === 'P0002') return new DebtPaymentError('not_found', 'Dívida ou pagamento não encontrado.');
  if (e.details === 'debt_closed') return new DebtPaymentError('closed', 'Essa dívida já está quitada.');
  if (e.details === 'already_undone') return new DebtPaymentError('already_undone', 'Esse pagamento já foi desfeito.');
  if (e.details === 'final_installment_short') {
    return new DebtPaymentError('final_installment_short', 'A última parcela precisa quitar o saldo. Para um pagamento parcial, desmarque "Contar como parcela paga".');
  }
  if (e.details === 'installment_already_registered') {
    return new DebtPaymentError('already_registered', 'Essa parcela já foi registrada, talvez em outra janela. Confira a dívida antes de tentar de novo.');
  }
  return new DebtPaymentError('unknown', 'Não foi possível salvar o pagamento.');
}

function readResult(data: unknown): Omit<DebtPaymentResult, 'paymentId'> & { paymentId: string } {
  const r = (data ?? {}) as Record<string, unknown>;
  return {
    paymentId: typeof r['payment_id'] === 'string' ? r['payment_id'] : '',
    appliedCents: centsFromBigint(r['applied_cents']),
    remainingCents: centsFromBigint(r['remaining_cents']),
    paidInstallments: typeof r['paid_installments'] === 'number' ? r['paid_installments'] : 0,
    active: r['active'] !== false,
  };
}

export async function registerDebtPayment(uid: string, input: RegisterDebtPaymentInput): Promise<DebtPaymentResult> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new DebtPaymentError('unknown', 'Valor do pagamento inválido.');
  }
  const { data, error } = await getSupabase().rpc('register_debt_payment', {
    p_debt_id: input.debtId,
    p_amount_cents: input.amountCents,
    p_counts_installment: input.countsInstallment,
    p_paid_on: input.paidOn,
    p_source: input.source,
    p_transaction_id: input.transactionId ?? null,
    p_note: input.note ?? '',
  });
  if (error) {
    logSanitizedFirebaseError('debt_update', error);
    throw debtPaymentErrorFrom(error);
  }
  notifyLocalChange(tableChannelName('debts', uid));
  return readResult(data);
}

export interface RegisterPayrollInstallmentInput {
  debtId: string;
  amountCents: Centavos;
  /** Parcelas pagas que a dívida tinha quando a pessoa tocou. Se o banco já tiver outra contagem, nada é gravado. */
  expectedPaidInstallments: number;
  paidOn: string;
  note?: string;
}

/** Parcela do contracheque: conta como parcela e entra uma vez só, mesmo com duas abas. */
export async function registerPayrollInstallment(uid: string, input: RegisterPayrollInstallmentInput): Promise<DebtPaymentResult> {
  if (!Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
    throw new DebtPaymentError('unknown', 'Valor do pagamento inválido.');
  }
  if (!Number.isSafeInteger(input.expectedPaidInstallments) || input.expectedPaidInstallments < 0) {
    throw new DebtPaymentError('unknown', 'Parcelas pagas inválidas.');
  }
  const { data, error } = await getSupabase().rpc('register_payroll_installment', {
    p_debt_id: input.debtId,
    p_amount_cents: input.amountCents,
    p_expected_paid_installments: input.expectedPaidInstallments,
    p_paid_on: input.paidOn,
    p_note: input.note ?? '',
  });
  if (error) {
    logSanitizedFirebaseError('debt_update', error);
    throw debtPaymentErrorFrom(error);
  }
  notifyLocalChange(tableChannelName('debts', uid));
  return readResult(data);
}

export interface UndoDebtPaymentResult extends Omit<DebtPaymentResult, 'paymentId' | 'appliedCents'> {
  /** O lançamento criado junto com o pagamento também foi excluído. */
  transactionRemoved: boolean;
}

export async function undoDebtPayment(uid: string, paymentId: string): Promise<UndoDebtPaymentResult> {
  const { data, error } = await getSupabase().rpc('undo_debt_payment', { p_payment_id: paymentId });
  if (error) {
    logSanitizedFirebaseError('debt_update', error);
    throw debtPaymentErrorFrom(error);
  }
  notifyLocalChange(tableChannelName('debts', uid));
  const { remainingCents, paidInstallments, active } = readResult(data);
  const transactionRemoved = (data as Record<string, unknown> | null)?.['transaction_removed'] === true;
  return { remainingCents, paidInstallments, active, transactionRemoved };
}

const HISTORY_PAGE = 500;

/** Todo o histórico da dívida, em páginas: nada antigo fica escondido. */
export async function listDebtPayments(debtId: string): Promise<DebtPayment[]> {
  const rows: DebtPaymentRow[] = [];
  for (let from = 0; ; from += HISTORY_PAGE) {
    const { data, error } = await getSupabase()
      .from('debt_payments')
      .select('id, debt_id, amount_cents, applied_cents, counts_installment, installment_applied, paid_on, source, transaction_id, note, created_at, undone_at')
      .eq('debt_id', debtId)
      .order('paid_on', { ascending: false })
      .order('created_at', { ascending: false })
      .order('id', { ascending: true })
      .range(from, from + HISTORY_PAGE - 1);
    if (error) {
      logSanitizedFirebaseError('debt_load', error);
      throw new DebtPaymentError('unknown', 'Não foi possível carregar o histórico.');
    }
    const page = (data ?? []) as DebtPaymentRow[];
    rows.push(...page);
    if (page.length < HISTORY_PAGE) break;
  }
  return rows.map(mapDebtPaymentRow);
}

const LINKED_PAGE = 1000;

/** Lançamentos que já abateram uma dívida (abatimentos não desfeitos), lidos em páginas. */
export async function listLinkedTransactionIds(): Promise<Set<string>> {
  const ids = new Set<string>();
  for (let from = 0; ; from += LINKED_PAGE) {
    const { data, error } = await getSupabase()
      .from('debt_payments')
      .select('transaction_id')
      .not('transaction_id', 'is', null)
      .is('undone_at', null)
      .order('id', { ascending: true })
      .range(from, from + LINKED_PAGE - 1);
    if (error) {
      logSanitizedFirebaseError('debt_load', error);
      throw new Error('Não foi possível ler os pagamentos já abatidos.');
    }
    const page = (data ?? []) as { transaction_id: string | null }[];
    for (const r of page) if (typeof r.transaction_id === 'string') ids.add(r.transaction_id);
    if (page.length < LINKED_PAGE) break;
  }
  return ids;
}

/** "2026-12-10" → "10/12/2026" (data civil, sem fuso). */
export function paidOnLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}
