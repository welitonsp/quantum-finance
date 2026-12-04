// Excluir todos os lançamentos de uma vez, protegido por senha.
// Confirma a senha (e o código do autenticador, se a conta tiver) logo antes de
// chamar a RPC delete_all_my_transactions, que exige login de até 5 minutos.
import type { SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from '../../api/supabase/client';
import { listTotpFactors, verifyTotpSignIn } from '../../api/supabase/auth';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';

export type DeleteAllErrorCode =
  | 'NO_PASSWORD_LOGIN'
  | 'WRONG_PASSWORD'
  | 'TOTP_REQUIRED'
  | 'WRONG_TOTP'
  | 'REQUIRES_RECENT_LOGIN'
  | 'DELETE_FAILED';

export class DeleteAllTransactionsError extends Error {
  constructor(public readonly code: DeleteAllErrorCode) {
    super(code);
    this.name = 'DeleteAllTransactionsError';
  }
}

/** A conta tem verificação em duas etapas? A tela usa para pedir o código. */
export async function accountHasTotp(client: SupabaseClient = getSupabase()): Promise<boolean> {
  try {
    return (await listTotpFactors(client)).length > 0;
  } catch {
    return false;
  }
}

/** Confirma a senha (e o TOTP) e apaga todos os lançamentos. Devolve quantos. */
export async function deleteAllTransactionsWithPassword(
  password: string,
  totpCode: string,
  beforeDelete: () => Promise<void> = async () => {},
  client: SupabaseClient = getSupabase(),
): Promise<number> {
  const { data: userData } = await client.auth.getUser();
  const email = userData.user?.email;
  if (!email) throw new DeleteAllTransactionsError('NO_PASSWORD_LOGIN');

  const { error: signInError } = await client.auth.signInWithPassword({ email, password });
  if (signInError) throw new DeleteAllTransactionsError('WRONG_PASSWORD');

  if (await accountHasTotp(client)) {
    if (!totpCode.trim()) throw new DeleteAllTransactionsError('TOTP_REQUIRED');
    try {
      await verifyTotpSignIn(totpCode, client);
    } catch {
      throw new DeleteAllTransactionsError('WRONG_TOTP');
    }
  }

  // Cópia de segurança (download) depois da senha conferida e antes de apagar.
  await beforeDelete();

  const { data, error } = await client.rpc('delete_all_my_transactions');
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === 'QF401' || code === '42501') throw new DeleteAllTransactionsError('REQUIRES_RECENT_LOGIN');
    logSanitizedFirebaseError('transaction_delete_batch', error);
    throw new DeleteAllTransactionsError('DELETE_FAILED');
  }
  return typeof data === 'number' ? data : Number(data ?? 0);
}
