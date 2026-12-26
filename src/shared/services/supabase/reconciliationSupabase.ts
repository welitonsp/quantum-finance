// Fechamento do mês no Supabase (RPC reconcile_account): o usuário informa o
// saldo do extrato e o servidor calcula o saldo do app na mesma data, grava os
// dois e devolve a diferença e os lançamentos ainda não conciliados.
import { getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import type { Centavos } from '../../types/money';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';

export interface ReconciliationResult {
  /** Data em que os saldos foram comparados (fim do mês, ou hoje no mês corrente). */
  referenceDate: string;
  computedCents: Centavos;
  /** Extrato − app. Zero = mês fechado. */
  differenceCents: Centavos;
  /** Lançamentos da conta no mês que ainda não foram marcados como conciliados. */
  pendingCount: number;
}

function readSignedCents(value: unknown): Centavos | null {
  const n = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  return typeof n === 'number' && Number.isSafeInteger(n) ? n as Centavos : null;
}

export function parseReconciliation(data: unknown): ReconciliationResult | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const date = r['reference_date'];
  if (typeof date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const utc = new Date(date + 'T00:00:00Z');
  if (!Number.isFinite(utc.getTime()) || utc.toISOString().slice(0, 10) !== date) return null;
  const computed = readSignedCents(r['computed_cents']);
  const difference = readSignedCents(r['difference_cents']);
  const pending = readSignedCents(r['pending_count']);
  if (computed === null || difference === null || pending === null || pending < 0) return null;
  return { referenceDate: date, computedCents: computed, differenceCents: difference, pendingCount: pending };
}

/** Mensagem curta para o usuário a partir do erro do banco (sem detalhes internos). */
function friendlyMessage(message: string | undefined): string {
  if (message?.includes('abertura')) return 'Esse mês é anterior ao saldo de abertura da conta.';
  if (message?.includes('não começou')) return 'Esse mês ainda não começou.';
  if (message?.includes('duas etapas')) return 'Confirme a verificação em duas etapas e tente de novo.';
  return 'Não foi possível conferir o extrato agora.';
}

export async function reconcileAccountSupabase(
  accountId: string,
  month: string,
  statementCents: Centavos,
): Promise<ReconciliationResult> {
  const { data, error } = await getSupabase().rpc('reconcile_account', {
    p_account_id: accountId,
    p_month: month,
    p_statement_cents: statementCents,
  });
  if (error) {
    logSanitizedFirebaseError('account_reconcile', error);
    throw new Error(friendlyMessage(error.message));
  }
  const parsed = parseReconciliation(data);
  if (!parsed || parsed.referenceDate.slice(0, 7) !== month
    || statementCents - parsed.computedCents !== parsed.differenceCents) {
    throw new Error('Não foi possível confirmar o resultado da conferência. Confira a data e o saldo do extrato.');
  }
  return parsed;
}

// ─── Saldo do extrato importado (RPC apply_statement_balance) ─────────────────

export interface StatementBalanceResult {
  /** Nova data de abertura da conta (dia anterior ao primeiro lançamento do extrato). */
  openingDate: string;
  openingCents: Centavos;
  /** Lançamentos OFX sem conta que passaram para a conta escolhida. */
  linkedCount: number;
  /** Quanto o saldo de abertura mudou para bater com o banco. */
  adjustmentCents: Centavos;
}

export function parseStatementBalance(data: unknown): StatementBalanceResult | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r['opening_date'] !== 'string') return null;
  const linked = Number(r['linked_count']);
  return {
    openingDate: r['opening_date'],
    openingCents: centsFromBigint(r['opening_cents']),
    linkedCount: Number.isSafeInteger(linked) && linked >= 0 ? linked : 0,
    adjustmentCents: centsFromBigint(r['adjustment_cents']),
  };
}

/**
 * Depois de importar um OFX: liga os lançamentos do período à conta escolhida
 * e ajusta o saldo de abertura para que o saldo do app na data do extrato seja
 * o saldo informado pelo banco.
 */
export async function applyStatementBalanceSupabase(
  accountId: string,
  statementDate: string,
  statementCents: Centavos,
  firstDate: string,
): Promise<StatementBalanceResult> {
  const { data, error } = await getSupabase().rpc('apply_statement_balance', {
    p_account_id: accountId,
    p_statement_date: statementDate,
    p_statement_cents: statementCents,
    p_first_date: firstDate,
  });
  if (error) {
    logSanitizedFirebaseError('account_statement_balance', error);
    throw new Error(
      error.message?.includes('duas etapas')
        ? 'Confirme a verificação em duas etapas e tente de novo.'
        : 'Não foi possível ajustar o saldo da conta agora.',
    );
  }
  const parsed = parseStatementBalance(data);
  if (!parsed) throw new Error('Não foi possível ajustar o saldo da conta agora.');
  return parsed;
}

// ─── Conferências já feitas ───────────────────────────────────────────────────

/** Diferença (extrato − app) de cada conta conferida no mês. Lança se a leitura falhar. */
export async function readMonthReconciliations(month: string): Promise<Map<string, Centavos>> {
  const { data, error } = await getSupabase()
    .from('account_reconciliations')
    .select('account_id, difference_cents')
    .eq('month', month);
  if (error) {
    logSanitizedFirebaseError('account_reconcile', error);
    throw new Error('Não foi possível ler as conferências.');
  }
  const done = new Map<string, Centavos>();
  for (const row of data) {
    const cents = readSignedCents(row.difference_cents);
    if (typeof row.account_id === 'string' && cents !== null) done.set(row.account_id, cents);
  }
  return done;
}
