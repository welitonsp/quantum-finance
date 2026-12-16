// Excluir lançamentos de uma vez (todos ou de um período), protegido por senha.
// Confirma a senha (e o código do autenticador, se a conta tiver) logo antes de
// chamar a RPC delete_my_transactions, que exige login de até 5 minutos.
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../../api/supabase/client';
import { listTotpFactors, verifyTotpSignIn } from '../../api/supabase/auth';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';

export type DeleteTransactionsErrorCode =
  | 'NO_PASSWORD_LOGIN'
  | 'WRONG_PASSWORD'
  | 'TOTP_REQUIRED'
  | 'WRONG_TOTP'
  | 'INVALID_PERIOD'
  | 'REQUIRES_RECENT_LOGIN'
  | 'EXPORT_INCOMPLETE'
  | 'DELETE_FAILED';

export class DeleteTransactionsError extends Error {
  constructor(public readonly code: DeleteTransactionsErrorCode) {
    super(code);
    this.name = 'DeleteTransactionsError';
  }
}

/** Datas ISO inclusivas; null = sem limite daquele lado (os dois null = tudo). */
export interface DeletePeriod {
  from: string | null;
  to:   string | null;
}

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidPeriod({ from, to }: DeletePeriod): boolean {
  if (from !== null && !ISO_DATE.test(from)) return false;
  if (to !== null && !ISO_DATE.test(to)) return false;
  return from === null || to === null || from <= to;
}

/** A conta tem verificação em duas etapas? A tela usa para pedir o código. */
export async function accountHasTotp(client: SupabaseClient = getSupabase()): Promise<boolean> {
  try {
    return (await listTotpFactors(client)).length > 0;
  } catch {
    return false;
  }
}

/** Quantos lançamentos (ativos) há no período, para a tela mostrar antes de apagar. */
export async function countTransactionsInPeriod(
  period: DeletePeriod,
  client: SupabaseClient = getSupabase(),
): Promise<number | null> {
  if (!isValidPeriod(period)) return null;
  let q = client.from('transactions').select('id', { count: 'exact', head: true }).is('deleted_at', null);
  if (period.from) q = q.gte('date', period.from);
  if (period.to) q = q.lte('date', period.to);
  const { count, error } = await q;
  return error ? null : (count ?? 0);
}

/** Confirma a senha (e o TOTP) e apaga os lançamentos do período. Devolve quantos. */
export async function deleteTransactionsWithPassword(
  password: string,
  totpCode: string,
  period: DeletePeriod,
  beforeDelete: () => Promise<void> = async () => {},
  client: SupabaseClient = getSupabase(),
): Promise<number> {
  if (!isValidPeriod(period)) throw new DeleteTransactionsError('INVALID_PERIOD');

  const { data: userData } = await client.auth.getUser();
  const email = userData.user?.email;
  if (!email) throw new DeleteTransactionsError('NO_PASSWORD_LOGIN');

  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new DeleteTransactionsError('WRONG_PASSWORD');

  if (await accountHasTotp(client)) {
    if (!totpCode.trim()) throw new DeleteTransactionsError('TOTP_REQUIRED');
    try {
      await verifyTotpSignIn(totpCode, client);
    } catch {
      throw new DeleteTransactionsError('WRONG_TOTP');
    }
  }

  // Cópia de segurança (download) depois da senha conferida e antes de apagar.
  // Se ela lançar (ex.: EXPORT_INCOMPLETE), a RPC não é chamada.
  await beforeDelete();

  const { data, error } = await client.rpc('delete_my_transactions', { p_from: period.from, p_to: period.to });
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === 'QF401' || code === '42501') throw new DeleteTransactionsError('REQUIRES_RECENT_LOGIN');
    if (code === '22023') throw new DeleteTransactionsError('INVALID_PERIOD');
    logSanitizedFirebaseError('transaction_delete_batch', error);
    throw new DeleteTransactionsError('DELETE_FAILED');
  }
  return typeof data === 'number' ? data : Number(data ?? 0);
}
