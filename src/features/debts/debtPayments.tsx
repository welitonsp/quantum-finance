import { useCallback, useEffect, useRef, useState } from 'react';
import { History, Loader2, Undo2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { getSupabase } from '../../shared/api/supabase/client';
import { DATA_BACKEND } from '../../shared/config/backend';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { formatBRL, type Centavos } from '../../shared/types/money';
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

/** Só o backend Supabase tem a tabela de histórico. */
export function debtPaymentsEnabled(): boolean {
  return DATA_BACKEND === 'supabase';
}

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

/** "2026-12-10" → "10/12/2026" (data civil, sem fuso). */
export function paidOnLabel(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

/** Histórico de pagamentos de uma dívida, carregado só quando aberto. */
/**
 * refreshKey muda quando o saldo ou as parcelas da dívida mudam (um pagamento
 * registrado ou desfeito em qualquer lugar): com o histórico aberto, recarrega.
 */
export function DebtPaymentHistory({ uid, debtId, refreshKey }: { uid: string; debtId: string; refreshKey?: string | undefined }) {
  const [open, setOpen] = useState(false);
  const [payments, setPayments] = useState<DebtPayment[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [undoingId, setUndoingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setFailed(false);
    try {
      setPayments(await listDebtPayments(debtId));
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [debtId]);

  const lastKey = useRef(refreshKey);
  useEffect(() => {
    if (lastKey.current === refreshKey) return;
    lastKey.current = refreshKey;
    if (open) void load();
  }, [refreshKey, open, load]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    setConfirmId(null);
    if (next) void load();
  };

  const undo = async (payment: DebtPayment) => {
    setUndoingId(payment.id);
    try {
      const { transactionRemoved } = await undoDebtPayment(uid, payment.id);
      toast.success(transactionRemoved
        ? 'Pagamento desfeito. O valor voltou ao saldo e o lançamento criado com ele foi excluído.'
        : 'Pagamento desfeito. O valor voltou ao saldo.');
      setConfirmId(null);
      await load();
    } catch (err) {
      toast.error(err instanceof DebtPaymentError ? err.message : 'Não foi possível desfazer.');
    } finally {
      setUndoingId(null);
    }
  };

  return (
    <div className="mt-3 border-t border-quantum-border/60 pt-2">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex min-h-11 items-center gap-1 text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg"
      >
        <History className="w-3.5 h-3.5" aria-hidden="true" />
        {open ? 'Esconder pagamentos' : 'Ver pagamentos'}
      </button>
      {open && (
        <div className="mt-2 space-y-1.5" data-testid="debt-payment-history">
          {loading && payments === null && (
            <p role="status" className="text-xs text-quantum-fgMuted flex items-center gap-1">
              <Loader2 className="w-3 h-3 animate-spin" aria-hidden="true" /> Carregando pagamentos…
            </p>
          )}
          {failed && <p role="alert" className="text-xs text-red-400">Não foi possível carregar o histórico.</p>}
          {payments !== null && payments.length === 0 && !failed && (
            <p className="text-xs text-quantum-fgMuted">Nenhum pagamento abatido ainda.</p>
          )}
          {payments?.map(p => {
            const undone = p.undoneAt !== null;
            return (
              <div key={p.id} className={`flex items-center justify-between gap-2 text-xs ${undone ? 'opacity-60' : ''}`}>
                <div className="min-w-0">
                  <span className={`font-semibold text-quantum-fg ${undone ? 'line-through' : ''}`}>{formatBRL(p.appliedCents)}</span>
                  <span className="text-quantum-fgMuted"> · {paidOnLabel(p.paidOn)} · {DEBT_PAYMENT_SOURCE_LABELS[p.source]}</span>
                  {p.installmentApplied && <span className="text-quantum-fgMuted"> · 1 parcela</span>}
                  {p.note && <span className="text-quantum-fgMuted"> · {p.note}</span>}
                </div>
                {undone ? (
                  <span className="shrink-0 text-quantum-fgMuted">Desfeito</span>
                ) : confirmId === p.id ? (
                  <span className="shrink-0 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void undo(p)}
                      disabled={undoingId === p.id}
                      className="font-semibold text-red-400 hover:underline disabled:opacity-50"
                    >
                      Confirmar
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="text-quantum-fgMuted hover:text-quantum-fg">
                      Manter
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    onClick={() => setConfirmId(p.id)}
                    className="shrink-0 flex items-center gap-1 text-quantum-fgMuted hover:text-quantum-fg"
                    aria-label={`Desfazer pagamento de ${formatBRL(p.appliedCents)} em ${paidOnLabel(p.paidOn)}`}
                  >
                    <Undo2 className="w-3 h-3" aria-hidden="true" /> Desfazer
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
