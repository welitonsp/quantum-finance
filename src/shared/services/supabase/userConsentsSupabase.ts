// Consentimentos LGPD: cada operação usa o token do titular confirmado.
// O gatilho do banco registra cada concessão em data_processing_log.
import { createSupabaseForAccessToken, getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import type { UserConsents } from '../UserConsentsService';

interface ConsentRow {
  analytics: boolean | null;
  ai: boolean | null;
  updated_at: string | null;
}

function toDateLike(iso: string | null): UserConsents['updatedAt'] {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? null : { toDate: () => new Date(ms) };
}

function denied(): UserConsents {
  return { analytics: false, ai: false, updatedAt: null };
}

async function currentToken(uid: string): Promise<string> {
  const { data, error } = await getSupabase().auth.getSession();
  if (error || data.session?.user.id !== uid || !data.session.access_token) {
    throw new Error('REQUIRES_RECENT_LOGIN');
  }
  return data.session.access_token;
}

async function bindConsentClient(uid: string) {
  const token = await currentToken(uid);
  const { data, error } = await getSupabase().auth.getUser(token);
  if (error || data.user?.id !== uid) throw new Error('REQUIRES_RECENT_LOGIN');
  return createSupabaseForAccessToken(token);
}

/** Sem registro, sessão incompatível ou erro: nada consentido (fail-closed). */
export async function getUserConsentsSupabase(uid: string): Promise<UserConsents> {
  try {
    const client = await bindConsentClient(uid);
    const { data, error } = await client
      .from('user_consents').select('analytics, ai, updated_at').eq('user_id', uid).maybeSingle();
    if (error) throw error;
    await currentToken(uid);
    const row = data as ConsentRow | null;
    return {
      analytics: row?.analytics === true,
      ai: row?.ai === true,
      updatedAt: toDateLike(row?.updated_at ?? null),
    };
  } catch (error) {
    logSanitizedFirebaseError('user_consents_read', error);
    return denied();
  }
}

export async function saveUserConsentsSupabase(
  uid: string,
  consents: Omit<UserConsents, 'updatedAt'>,
): Promise<void> {
  try {
    const client = await bindConsentClient(uid);
    await currentToken(uid);
    const { error } = await client.from('user_consents').upsert(
      { user_id: uid, analytics: consents.analytics, ai: consents.ai },
      { onConflict: 'user_id' },
    );
    if (error) throw error;
    await currentToken(uid);
  } catch (error) {
    logSanitizedFirebaseError('user_consents_save', error);
    throw new Error('Não foi possível salvar os consentimentos.');
  }
}
