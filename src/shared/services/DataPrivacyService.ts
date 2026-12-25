
// ─── Constants ────────────────────────────────────────────────────────────────

// F-04 (LGPD): inventário completo das subcoleções sob users/{uid}. Coleções
// server-only (fcmTokens, dataProcessingLog, system_logs) que o cliente não pode
// ler retornam [] graciosamente — o gap fica documentado para o export server-side.
// `recurring` é alias de `recurringTasks` e `idempotency` é interno (não exportados).
export const EXPORTABLE_SUBCOLLECTIONS = [
  'transactions',
  'accounts',
  'audit_logs',
  'system_logs',
  'budgets',
  'categoryRules',
  'categories',
  'creditCards',
  'recurringTasks',
  'simulations',
  'debts',
  'goals',
  'scoreHistory',
  'challenges',
  'consents',
  'dataProcessingLog',
  'shoppingLists',
  'priceObservations',
  'fcmTokens',
  'decisions',
] as const;

import {
  deleteUserAccountSupabase,
  exportAllUserDataSupabase,
  type DeleteUserAccountOptions,
  type UserExportResult,
} from './supabase/dataPrivacySupabase';

export { ExportIncompleteError } from './supabase/dataPrivacySupabase';
export type { DeleteUserAccountOptions, UserExportResult } from './supabase/dataPrivacySupabase';

// ─── Helpers ──────────────────────────────────────────────────────────────────

export async function shortUidHash(uid: string): Promise<string> {
  const encoder = new TextEncoder();
  const data = encoder.encode(uid);
  const hashBuffer = await crypto.subtle.digest('SHA-256', data);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map(b => b.toString(16).padStart(2, '0')).join('').slice(0, 8);
}

// ─── Public API ───────────────────────────────────────────────────────────────

export function buildUserExportPayload(
  uidHash: string,
  collections: Record<string, unknown[]>,
  unavailableCollections: readonly string[],
  now = new Date(),
) {
  return {
    formatVersion: 1,
    purpose: 'data_portability',
    unavailableCollections,
    exportedAt: now.toISOString(),
    uid_hash: uidHash,
    collections,
  };
}

/**
 * Prepara a cópia sem iniciar o download. Quem precisar reconfirmar a sessão
 * deve fazê-lo depois da preparação e só então executar a entrega síncrona.
 */
export async function prepareUserExport(
  uid: string, collections: Record<string, unknown[]>, unavailableCollections: readonly string[],
): Promise<() => void> {
  const uidHash = await shortUidHash(uid);
  const now = new Date();
  const today = now.toISOString().slice(0, 10);
  const content = JSON.stringify(buildUserExportPayload(uidHash, collections, unavailableCollections, now), null, 2);

  return () => {
    const blob = new Blob([content], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `quantum-finance-dados-${today}.json`;
    anchor.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  };
}

export async function downloadUserExport(
  uid: string, collections: Record<string, unknown[]>, unavailableCollections: readonly string[],
): Promise<void> {
  (await prepareUserExport(uid, collections, unavailableCollections))();
}

export const exportAllUserData: (uid: string) => Promise<UserExportResult> = exportAllUserDataSupabase;

/**
 * Uma cópia incompleta interrompe a exclusão com ExportIncompleteError.
 */
export const deleteUserAccount: (uid: string, options?: DeleteUserAccountOptions) => Promise<void> =
  deleteUserAccountSupabase;
