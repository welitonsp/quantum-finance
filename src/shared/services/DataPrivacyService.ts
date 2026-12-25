import {
  collection,
  doc,
  getDocs,
  getDoc,
} from 'firebase/firestore';
import { httpsCallable } from 'firebase/functions';
import { db, auth, functions } from '../api/firebase/index';
import { logSanitizedFirebaseError } from '../lib/firebaseErrorHandling';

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

import { DATA_BACKEND } from '../config/backend';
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

function omitImportHash(data: Record<string, unknown>): Record<string, unknown> {
  const { importHash: _omitted, ...rest } = data;
  void _omitted;
  return rest;
}

async function readSubcollection(
  uid: string,
  name: string,
): Promise<Array<{ id: string } & Record<string, unknown>>> {
  const snap = await getDocs(collection(db, 'users', uid, name));
  return snap.docs.map(d => ({ id: d.id, ...omitImportHash(d.data() as Record<string, unknown>) }));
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

/**
 * Reads all user subcollections, assembles an anonymised JSON export, and
 * triggers a browser download. The uid is never written in plain text — only
 * the first 8 hex chars of its SHA-256 hash are included for reference.
 */
async function exportAllUserDataFirebase(uid: string): Promise<UserExportResult> {
  const collections: Record<string, unknown[]> = {};
  const unavailableCollections: string[] = [];

  for (const name of EXPORTABLE_SUBCOLLECTIONS) {
    try {
      collections[name] = await readSubcollection(uid, name);
    } catch (err) {
      logSanitizedFirebaseError('data_export', err);
      collections[name] = [];
      unavailableCollections.push(name);
    }
  }

  // usage/ai_calls is a single document, not a subcollection
  try {
    const usageDoc = await getDoc(doc(db, 'users', uid, 'usage', 'ai_calls'));
    collections['usage_ai_calls'] = usageDoc.exists()
      ? [omitImportHash(usageDoc.data() as Record<string, unknown>)]
      : [];
  } catch (err) {
    logSanitizedFirebaseError('data_export', err);
    collections['usage_ai_calls'] = [];
    unavailableCollections.push('usage_ai_calls');
  }

  await downloadUserExport(uid, collections, unavailableCollections);
  return { unavailableCollections, sessionRejected: false };
}

/**
 * Full account deletion flow (Blaze — hard delete via Admin SDK):
 *   1. Export all data so the user keeps a copy.
 *   2. Call `deleteUserData` Cloud Function → recursiveDelete(users/{uid}) + auth.deleteUser(uid).
 *
 * Throws `'REQUIRES_RECENT_LOGIN'` when Firebase Auth rejects the deletion
 * because the session is too old — the caller must prompt a re-login.
 */
async function deleteUserAccountFirebase(uid: string): Promise<void> {
  void uid; // uid verified server-side via request.auth.uid

  // Step 1 — Export so the user has their data before anything is removed.
  await exportAllUserDataFirebase(auth.currentUser?.uid ?? uid);

  // Step 2 — Hard delete via server-trusted callable (Admin SDK recursiveDelete).
  try {
    const callDelete = httpsCallable<Record<string, never>, { deleted: boolean }>(
      functions, 'deleteUserData'
    );
    await callDelete({});
  } catch (err) {
    const code = (err as { code?: string }).code ?? '';
    // functions/failed-precondition = step-up exigido pelo servidor (F-06).
    if (
      code === 'functions/unauthenticated' ||
      code === 'auth/requires-recent-login' ||
      code === 'functions/failed-precondition'
    ) {
      throw new Error('REQUIRES_RECENT_LOGIN');
    }
    logSanitizedFirebaseError('data_delete_account', err);
    throw err;
  }
}

/** Firebase ou Supabase, escolhido no build (VITE_AUTH_PROVIDER). */
export const exportAllUserData: (uid: string) => Promise<UserExportResult> =
  DATA_BACKEND === 'supabase' ? exportAllUserDataSupabase : exportAllUserDataFirebase;

/**
 * No Supabase (produção), uma cópia incompleta interrompe a exclusão com
 * ExportIncompleteError. O caminho Firebase legado não recebe opções e mantém
 * o comportamento anterior (fora do build publicado).
 */
export const deleteUserAccount: (uid: string, options?: DeleteUserAccountOptions) => Promise<void> =
  DATA_BACKEND === 'supabase' ? deleteUserAccountSupabase : deleteUserAccountFirebase;
