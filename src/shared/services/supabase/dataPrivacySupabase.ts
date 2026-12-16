// LGPD no Supabase: exportação dos dados do usuário, registro de pedidos e
// exclusão da conta (RPC delete_my_account, com login recente, em cascata).
import { createSupabaseForAccessToken, getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import { downloadUserExport } from '../DataPrivacyService';
import type { DataProcessingEventType, DataProcessingLogEntry } from '../DataProcessingLog';

/** Tabelas exportadas e as colunas que dão ordem estável para paginar. */
export const EXPORTABLE_TABLES: ReadonlyArray<{ table: string; order: string | readonly string[] }> = [
  { table: 'transactions', order: 'id' },
  { table: 'transaction_history', order: 'id' },
  { table: 'accounts', order: 'id' },
  { table: 'account_history', order: 'id' },
  { table: 'credit_cards', order: 'id' },
  { table: 'categories', order: 'id' },
  { table: 'category_rules', order: 'id' },
  { table: 'budgets', order: 'id' },
  { table: 'goals', order: 'id' },
  { table: 'debts', order: 'id' },
  { table: 'recurring_tasks', order: 'id' },
  { table: 'recurring_execution_links', order: ['origin_task_id', 'occurrence_month'] },
  { table: 'planning_history', order: 'id' },
  { table: 'score_history', order: 'month' },
  { table: 'challenges', order: 'id' },
  { table: 'user_consents', order: 'created_at' },
  { table: 'data_processing_log', order: 'id' },
  { table: 'shopping_lists', order: 'id' },
  { table: 'price_observations', order: 'id' },
  { table: 'push_tokens', order: 'token' },
  { table: 'ai_decisions', order: 'id' },
  { table: 'account_reconciliations', order: 'id' },
  { table: 'nfce_tributos', order: 'id' },
  { table: 'shopping_product_alias_events', order: 'id' },
];

const EXPORT_CHUNK = 1000;

/** O identificador do usuário e o importHash nunca entram no arquivo exportado. */
const OMITTED_COLUMNS = new Set(['user_id', 'import_hash']);

/**
 * EX02: colunas que funcionam como credencial ficam fora da cópia comum.
 * O token de push identifica o aparelho para envio de notificações; levá-lo num
 * arquivo não serve à portabilidade e permitiria enviar mensagens ao aparelho.
 * Permanece a data de cadastro, que mostra que existe um aparelho registrado.
 */
export const OMITTED_COLUMNS_BY_TABLE: Readonly<Record<string, readonly string[]>> = {
  push_tokens: ['token'],
};

export function sanitizeExportRow(row: Record<string, unknown>, table?: string): Record<string, unknown> {
  const perTable = table ? OMITTED_COLUMNS_BY_TABLE[table] ?? [] : [];
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    if (!OMITTED_COLUMNS.has(key) && !perTable.includes(key)) out[key] = value;
  }
  return out;
}

async function currentSessionToken(uid: string): Promise<string> {
  const { data, error } = await getSupabase().auth.getSession();
  const session = data.session;
  if (error || session?.user.id !== uid || !session.access_token) {
    throw new Error('REQUIRES_RECENT_LOGIN');
  }
  return session.access_token;
}

async function bindPrivacyClient(uid: string) {
  const token = await currentSessionToken(uid);
  const { data, error } = await getSupabase().auth.getUser(token);
  if (error || data.user?.id !== uid) throw new Error('REQUIRES_RECENT_LOGIN');
  return createSupabaseForAccessToken(token);
}

async function readTable(client: Awaited<ReturnType<typeof bindPrivacyClient>>, table: string, order: string | readonly string[]): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += EXPORT_CHUNK) {
    let query = client.from(table).select('*');
    for (const column of typeof order === 'string' ? [order] : order) {
      query = query.order(column, { ascending: true });
    }
    const { data, error } = await query.range(from, from + EXPORT_CHUNK - 1);
    if (error) throw error;
    const chunk = (data ?? []) as Record<string, unknown>[];
    rows.push(...chunk.map(row => sanitizeExportRow(row, table)));
    if (chunk.length < EXPORT_CHUNK) return rows;
  }
}

/**
 * Códigos do PostgREST para token vencido, ausente ou inválido. Falta de
 * permissão (42501) e tabela ausente (PGRST205) não são sessão: viram coleção
 * indisponível, que o usuário pode revisar.
 */
const SESSION_ERROR_CODES = new Set(['PGRST301', 'PGRST302', 'PGRST303']);

function isSessionError(err: unknown): boolean {
  const code = (err as { code?: unknown } | null)?.code;
  return typeof code === 'string' && SESSION_ERROR_CODES.has(code);
}

/** Resultado da cópia: quais tabelas não puderam ser lidas por completo. */
export interface UserExportResult {
  unavailableCollections: string[];
  /** Alguma leitura falhou por sessão vencida ou sem permissão. */
  sessionRejected: boolean;
}

export async function exportAllUserDataSupabase(uid: string): Promise<UserExportResult> {
  return exportWithBoundClient(uid, await bindPrivacyClient(uid));
}

async function exportWithBoundClient(uid: string, client: Awaited<ReturnType<typeof bindPrivacyClient>>): Promise<UserExportResult> {
  const collections: Record<string, unknown[]> = {};
  const unavailableCollections: string[] = [];
  let sessionRejected = false;
  for (const { table, order } of EXPORTABLE_TABLES) {
    try {
      collections[table] = await readTable(client, table, order);
    } catch (err) {
      // Uma página que falha invalida a tabela inteira: nunca entregar só o começo.
      logSanitizedFirebaseError('data_export', err);
      collections[table] = [];
      unavailableCollections.push(table);
      if (isSessionError(err)) sessionRejected = true;
    }
  }
  await currentSessionToken(uid);
  await downloadUserExport(uid, collections, unavailableCollections);
  return { unavailableCollections, sessionRejected };
}

/**
 * A cópia entregue antes da exclusão ficou incompleta. A exclusão NÃO foi
 * pedida ao banco. O usuário pode tentar de novo ou, depois de revisar a lista,
 * prosseguir aceitando exatamente essas coleções ausentes.
 */
export class ExportIncompleteError extends Error {
  readonly unavailableCollections: readonly string[];
  constructor(unavailableCollections: readonly string[]) {
    super('EXPORT_INCOMPLETE');
    this.name = 'ExportIncompleteError';
    this.unavailableCollections = [...unavailableCollections];
  }
}

export interface DeleteUserAccountOptions {
  /**
   * Coleções que o usuário revisou e aceitou excluir sem cópia. Só libera a
   * exclusão se TODAS as coleções indisponíveis da nova tentativa estiverem aqui.
   */
  acceptMissingCollections?: readonly string[];
}

/**
 * Exporta (cópia para o usuário) e apaga a conta. Sem login recente o banco
 * recusa com QF401 → 'REQUIRES_RECENT_LOGIN', como no fluxo do Firebase.
 * Se a cópia ficar incompleta, lança ExportIncompleteError sem chamar a RPC,
 * a menos que o usuário tenha aceitado explicitamente cada coleção ausente.
 */
export async function deleteUserAccountSupabase(
  uid: string,
  options: DeleteUserAccountOptions = {},
): Promise<void> {
  const client = await bindPrivacyClient(uid);
  const { unavailableCollections, sessionRejected } = await exportWithBoundClient(uid, client);
  // Sessão vencida durante a cópia: pedir novo login, nunca oferecer "prosseguir".
  if (sessionRejected) throw new Error('REQUIRES_RECENT_LOGIN');
  const accepted = new Set(options.acceptMissingCollections ?? []);
  if (unavailableCollections.some((table) => !accepted.has(table))) {
    throw new ExportIncompleteError(unavailableCollections);
  }
  await currentSessionToken(uid);
  const { error } = await client.rpc('delete_my_account');
  if (error) {
    const code = (error as { code?: unknown }).code;
    if (code === 'QF401' || code === '42501' || code === 'PGRST301') throw new Error('REQUIRES_RECENT_LOGIN');
    // D1: valor em aberto em grupo compartilhado bloqueia a exclusão no banco.
    if (code === 'QF409') throw new Error('GROUP_OBLIGATIONS_OPEN');
    logSanitizedFirebaseError('data_delete_account', error);
    throw new Error('Não foi possível excluir a conta.');
  }
  // O usuário não existe mais: encerra a sessão local para o app voltar ao login.
  try {
    await currentSessionToken(uid);
    await getSupabase().auth.signOut({ scope: 'local' });
  } catch (err) {
    logSanitizedFirebaseError('data_delete_account', err);
  }
}

/** "consent_granted" é gravado pelo gatilho do consentimento no banco, não pelo app. */
export async function logDataProcessingEventSupabase(
  _uid: string,
  eventType: DataProcessingEventType,
  details?: string,
): Promise<void> {
  if (eventType === 'consent_granted') return;
  const { error } = await getSupabase().rpc('log_data_processing_event', {
    p_event_type: eventType,
    p_details: details ? details.slice(0, 200) : null,
  });
  if (error) logSanitizedFirebaseError('data_processing_log', error);
}

interface ProcessingLogRow {
  id: number | string;
  event_type: string;
  details: string | null;
  created_at: string | null;
}

export async function getDataProcessingLogSupabase(
  _uid: string,
  maxEntries = 20,
): Promise<DataProcessingLogEntry[]> {
  const { data, error } = await getSupabase()
    .from('data_processing_log')
    .select('id, event_type, details, created_at')
    .order('created_at', { ascending: false })
    .limit(maxEntries);
  if (error) {
    logSanitizedFirebaseError('data_processing_log_read', error);
    return [];
  }
  return ((data ?? []) as ProcessingLogRow[]).map((row) => {
    const ms = row.created_at ? Date.parse(row.created_at) : Number.NaN;
    const entry: DataProcessingLogEntry = {
      id: String(row.id),
      eventType: row.event_type as DataProcessingEventType,
      createdAt: Number.isNaN(ms) ? null : { toDate: () => new Date(ms) },
    };
    if (row.details) entry.details = row.details;
    return entry;
  });
}
