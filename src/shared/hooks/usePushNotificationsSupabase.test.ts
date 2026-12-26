import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';

const { rpc, upsert, remove, find } = vi.hoisted(() => ({ rpc: vi.fn(), upsert: vi.fn(), remove: vi.fn(), find: vi.fn() }));
vi.mock('../api/supabase/client', () => ({
  getSupabase: () => ({
    rpc,
    from: () => ({
      upsert,
      delete: () => ({ eq: remove }),
      select: () => ({ eq: () => ({ maybeSingle: find }) }),
    }),
  }),
}));
vi.mock('../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { usePushNotificationsSupabase } from './usePushNotificationsSupabase';

const KEY = 'BAECAw';
const makeSubscription = () => ({
  options: { applicationServerKey: new Uint8Array([4, 1, 2, 3]).buffer },
  toJSON: () => ({ endpoint: 'https://web.push.apple.com/x' }),
  unsubscribe: vi.fn().mockResolvedValue(true),
});
const TOKEN = '{"endpoint":"https://web.push.apple.com/x"}';
let current: ReturnType<typeof makeSubscription> | null;
const subscribe = vi.fn();
const permission = { permission: 'default', requestPermission: vi.fn() };

function stubBrowser() {
  const registration = { pushManager: { getSubscription: async () => current, subscribe } };
  vi.stubGlobal('Notification', permission);
  vi.stubGlobal('PushManager', class {});
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true, value: { getRegistration: async () => registration, ready: Promise.resolve(registration) },
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  current = null;
  permission.permission = 'default';
  permission.requestPermission.mockResolvedValue('granted');
  rpc.mockResolvedValue({ data: KEY, error: null });
  upsert.mockResolvedValue({ error: null });
  remove.mockResolvedValue({ error: null });
  find.mockResolvedValue({ data: null });
  subscribe.mockImplementation(async () => { current = makeSubscription(); return current; });
  stubBrowser();
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(navigator, 'serviceWorker');
});

describe('usePushNotificationsSupabase', () => {
  it('liga: pede permissão, inscreve com a chave do servidor e grava o aparelho', async () => {
    const { result } = renderHook(() => usePushNotificationsSupabase('u1'));
    await act(() => result.current.requestPermission());
    expect(subscribe).toHaveBeenCalledWith({ userVisibleOnly: true, applicationServerKey: new Uint8Array([4, 1, 2, 3]) });
    expect(upsert).toHaveBeenCalledWith({ user_id: 'u1', token: TOKEN }, expect.anything());
    expect(result.current.active).toBe(true);
  });

  it('recusada a permissão, não inscreve', async () => {
    permission.requestPermission.mockResolvedValue('denied');
    const { result } = renderHook(() => usePushNotificationsSupabase('u1'));
    await act(() => result.current.requestPermission());
    expect(subscribe).not.toHaveBeenCalled();
    expect(result.current).toMatchObject({ active: false, permission: 'denied', error: null });
  });

  it('servidor sem chave ou gravação recusada: mostra erro e não fica ligado', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null });
    const { result } = renderHook(() => usePushNotificationsSupabase('u1'));
    await act(() => result.current.requestPermission());
    expect(result.current.error).toMatch(/Não foi possível ligar/);
    upsert.mockResolvedValueOnce({ error: { code: '42501' } });
    await act(() => result.current.requestPermission());
    expect(result.current).toMatchObject({ active: false });
    expect(result.current.error).toMatch(/Não foi possível ligar/);
  });

  it('aparelho já inscrito para esta pessoa abre ligado, e desligar apaga a inscrição', async () => {
    current = makeSubscription();
    const { unsubscribe } = current;
    permission.permission = 'granted';
    find.mockResolvedValue({ data: { token: TOKEN } });
    const { result } = renderHook(() => usePushNotificationsSupabase('u1'));
    await waitFor(() => expect(result.current.active).toBe(true));
    await act(() => result.current.revokePermission());
    expect(remove).toHaveBeenCalledWith('token', TOKEN);
    expect(unsubscribe).toHaveBeenCalled();
    expect(result.current.active).toBe(false);
  });

  it('inscrição de outra conta no mesmo aparelho não aparece como ligada', async () => {
    current = makeSubscription();
    permission.permission = 'granted';
    const { result } = renderHook(() => usePushNotificationsSupabase('u2'));
    await waitFor(() => expect(find).toHaveBeenCalled());
    expect(result.current.active).toBe(false);
  });

  it('iPhone fora da Tela de Início: orienta a instalar', () => {
    vi.stubGlobal('PushManager', undefined);
    Reflect.deleteProperty(window, 'PushManager');
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)');
    const { result } = renderHook(() => usePushNotificationsSupabase('u1'));
    expect(result.current).toMatchObject({ isSupported: false, needsInstall: true });
    vi.restoreAllMocks();
  });
});
