import { usePushNotificationsSupabase } from './usePushNotificationsSupabase';

export interface PushNotificationState {
  permission: NotificationPermission;
  token: string | null;
  loading: boolean;
  error: string | null;
}

export interface PushNotifications extends PushNotificationState {
  isSupported: boolean;
  /** Este aparelho está recebendo avisos. */
  active: boolean;
  /** iPhone fora da Tela de Início: o Safari só avisa com o app instalado. */
  needsInstall?: boolean;
  notice?: string | null;
  requestPermission: () => Promise<void>;
  revokePermission: () => Promise<void>;
  sendTest?: () => Promise<void>;
}

export const usePushNotifications: (uid: string | null) => PushNotifications =
  usePushNotificationsSupabase;
