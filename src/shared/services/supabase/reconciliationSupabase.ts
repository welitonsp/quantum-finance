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

export function parseReconciliation(data: unknown): ReconciliationResult | null {
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  if (typeof r['reference_date'] !== 'string') return null;
  const pending = Number(r['pending_count']);
  return {
    referenceDate: r['reference_date'],
    computedCents: centsFromBigint(r['computed_cents']),
    differenceCents: centsFromBigint(r['difference_cents']),
    pendingCount: Number.isSafeInteger(pending) && pending >= 0 ? pending : 0,
  };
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
  if (!parsed) throw new Error('Não foi possível conferir o extrato agora.');
  return parsed;
}
