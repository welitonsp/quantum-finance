// Caixa de entrada dos SMS do cartão. O iPhone entrega o texto direto no banco
// (receive_card_sms) com uma chave que só serve para isso. Aqui a pessoa cria ou
// cancela a chave e vê o que chegou; nada vira lançamento neste ponto.
import { useCallback, useEffect, useState } from 'react';
import { getSupabase, resolveSupabaseConfig } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';

export interface CardSmsKey { createdAt: string; lastUsedAt: string | null }
export interface CardSms { id: string; body: string; receivedAt: string }
/** O que se cola no app Atalhos. A chave existe só até sair da tela. */
export interface CardSmsSetup { url: string; apiKey: string; key: string }

export const CARD_SMS_LIST_LIMIT = 50;

export function useCardSms(uid: string) {
  const [keyInfo, setKeyInfo] = useState<CardSmsKey | null>(null);
  const [messages, setMessages] = useState<CardSms[]>([]);
  const [setup, setSetup] = useState<CardSmsSetup | null>(null);
  const [status, setStatus] = useState<'loading' | 'ready' | 'unavailable'>('loading');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    const db = getSupabase();
    const [key, inbox] = await Promise.all([
      db.from('card_sms_keys').select('created_at, last_used_at').maybeSingle(),
      db.from('card_sms_inbox').select('id, body, received_at')
        .order('received_at', { ascending: false }).limit(CARD_SMS_LIST_LIMIT),
    ]);
    if (key.error) throw key.error;
    if (inbox.error) throw inbox.error;
    const row = key.data as { created_at: string; last_used_at: string | null } | null;
    setKeyInfo(row ? { createdAt: row.created_at, lastUsedAt: row.last_used_at } : null);
    setMessages(((inbox.data ?? []) as Array<{ id: string; body: string; received_at: string }>)
      .map(item => ({ id: item.id, body: item.body, receivedAt: item.received_at })));
    setStatus('ready');
  }, []);

  useEffect(() => {
    setSetup(null);
    setStatus('loading');
    load().catch((err: unknown) => {
      logSanitizedFirebaseError('card_sms', err);
      setStatus('unavailable');
    });
  }, [uid, load]);

  const run = useCallback(async (action: () => Promise<void>, message: string) => {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (err) {
      logSanitizedFirebaseError('card_sms', err);
      setError(message);
    } finally {
      setBusy(false);
    }
  }, []);

  const refresh = useCallback(() => run(load, 'Não foi possível atualizar. Tente de novo.'), [run, load]);

  const createKey = useCallback(() => run(async () => {
    const config = resolveSupabaseConfig(import.meta.env as Record<string, string | boolean | undefined>);
    if (!config) throw new Error('card_sms_config');
    const { data, error: rpcError } = await getSupabase().rpc('create_card_sms_key');
    if (rpcError) throw rpcError;
    if (typeof data !== 'string' || !data) throw new Error('card_sms_key_shape');
    // Primeiro mostra: a chave não volta a aparecer se a recarga falhar.
    setSetup({ url: `${config.url}/rest/v1/rpc/receive_card_sms`, apiKey: config.anonKey, key: data });
    await load();
  }, 'Não foi possível concluir. Confira a situação abaixo e tente de novo.'), [run, load]);

  const revokeKey = useCallback(() => run(async () => {
    const { error: deleteError } = await getSupabase().from('card_sms_keys').delete().eq('user_id', uid);
    if (deleteError) throw deleteError;
    setSetup(null);
    setKeyInfo(null);
  }, 'Não foi possível cancelar a chave. Ela continua valendo; tente de novo.'), [run, uid]);

  const removeMessage = useCallback((id: string) => run(async () => {
    const { error: deleteError } = await getSupabase().from('card_sms_inbox').delete().eq('id', id);
    if (deleteError) throw deleteError;
    setMessages(list => list.filter(item => item.id !== id));
  }, 'Não foi possível apagar o SMS. Tente de novo.'), [run]);

  return { keyInfo, messages, setup, status, busy, error, refresh, createKey, revokeKey, removeMessage };
}
