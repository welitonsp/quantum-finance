// Avisos no aparelho pelo Web Push do próprio navegador, sem Firebase. A inscrição
// fica em push_tokens (RLS: só o dono) e o banco envia pela função lembrete-contas.
import { useCallback, useEffect, useState } from 'react';
import { getSupabase } from '../api/supabase/client';
import { logSanitizedFirebaseError } from '../lib/firebaseErrorHandling';
import type { PushNotifications } from './usePushNotifications';

function currentPermission(): NotificationPermission {
  return typeof Notification === 'undefined' ? 'default' : Notification.permission;
}

function isIos(): boolean {
  return /iPhone|iPad|iPod/.test(navigator.userAgent)
    // iPad se apresenta como Mac, mas tem toque
    || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
}

function isInstalled(): boolean {
  return (navigator as Navigator & { standalone?: boolean }).standalone === true
    || window.matchMedia?.('(display-mode: standalone)').matches === true;
}

export function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const bin = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

function sameKey(subscription: PushSubscription, key: Uint8Array): boolean {
  const current = subscription.options.applicationServerKey;
  if (!current) return false;
  const bytes = new Uint8Array(current);
  return bytes.length === key.length && bytes.every((b, i) => b === key[i]);
}

const asToken = (subscription: PushSubscription) => JSON.stringify(subscription.toJSON());

export function usePushNotificationsSupabase(uid: string | null): PushNotifications {
  const isSupported = typeof Notification !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window;
  const [permission, setPermission] = useState<NotificationPermission>(currentPermission);
  const [token, setToken] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Ligado = o aparelho tem inscrição E ela está gravada para este usuário.
  useEffect(() => {
    setToken(null);
    if (!uid || !isSupported) return;
    let active = true;
    void (async () => {
      const registration = await navigator.serviceWorker.getRegistration();
      const subscription = await registration?.pushManager.getSubscription();
      if (!subscription) return;
      const saved = asToken(subscription);
      const { data } = await getSupabase().from('push_tokens').select('token').eq('token', saved).maybeSingle();
      if (active && data) setToken(saved);
    })().catch((err: unknown) => logSanitizedFirebaseError('push_subscribe', err));
    return () => { active = false; };
  }, [uid, isSupported]);

  const run = useCallback(async (action: () => Promise<void>, message: string) => {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      await action();
    } catch (err) {
      logSanitizedFirebaseError('push_subscribe', err);
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  const requestPermission = useCallback(async () => {
    if (!uid || !isSupported) return;
    await run(async () => {
      // Primeiro de tudo: o iPhone só aceita o pedido logo depois do toque.
      const granted = await Notification.requestPermission();
      setPermission(granted);
      if (granted !== 'granted') return;
      const { data: publicKey, error: keyError } = await getSupabase().rpc('push_public_key');
      if (keyError) throw keyError;
      if (typeof publicKey !== 'string' || !publicKey) throw new Error('push_not_ready');
      const key = keyBytes(publicKey);
      const registration = await navigator.serviceWorker.ready;
      const old = await registration.pushManager.getSubscription();
      if (old && !sameKey(old, key)) await old.unsubscribe();
      const subscription = await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
      const next = asToken(subscription);
      const { error: saveError } = await getSupabase().from('push_tokens')
        .upsert({ user_id: uid, token: next }, { onConflict: 'user_id,token', ignoreDuplicates: true });
      if (saveError) throw saveError;
      setToken(next);
    }, 'Não foi possível ligar o lembrete. Tente de novo.');
  }, [uid, isSupported, run]);

  const revokePermission = useCallback(async () => {
    if (!uid || !token) return;
    await run(async () => {
      const { error: deleteError } = await getSupabase().from('push_tokens').delete().eq('token', token);
      if (deleteError) throw deleteError;
      setToken(null);
      const registration = await navigator.serviceWorker.getRegistration();
      await (await registration?.pushManager.getSubscription())?.unsubscribe();
    }, 'Não foi possível desligar o lembrete. Tente de novo.');
  }, [uid, token, run]);

  const sendTest = useCallback(async () => {
    await run(async () => {
      const { error: testError } = await getSupabase().rpc('request_test_push');
      if (testError) throw testError;
      setNotice('Teste enviado. O aviso deve chegar em alguns segundos.');
    }, 'Não foi possível enviar o teste. Tente de novo.');
  }, [run]);

  return {
    permission, token, loading, error, notice, isSupported,
    active: token !== null && permission === 'granted',
    needsInstall: !isSupported && isIos() && !isInstalled(),
    requestPermission, revokePermission, sendTest,
  };
}
