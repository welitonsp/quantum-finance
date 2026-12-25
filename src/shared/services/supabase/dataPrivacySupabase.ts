// LGPD no Supabase: exportação dos dados do usuário, registro de pedidos e
// exclusão da conta (RPC delete_my_account, com login recente, em cascata).
import { createSupabaseForAccessToken, getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import { takeAllReceipts } from './receiptStorage';
import { prepareUserExport } from '../DataPrivacyService';
import type { DataProcessingEventType, DataProcessingLogEntry } from '../DataProcessingLog';

interface ExportableTable {
  table: string;
  /** Colunas que dão ordem estável para paginar. */
  order: string | readonly string[];
  /** Colunas lidas; sem isso, todas. */
  columns?: string;
  /** Coluna do titular, quando a permissão do banco também mostra linhas de outras pessoas. */
  ownerColumn?: string;
}

/** Tabelas exportadas. */
export const EXPORTABLE_TABLES: ReadonlyArray<ExportableTable> = [
  { table: 'transactions', order: 'id' },
  { table: 'transaction_history', order: 'id' },
  { table: 'transaction_purges', order: 'id' },
  { table: 'accounts', order: 'id' },
  { table: 'account_history', order: 'id' },
  { table: 'credit_cards', order: 'id' },
  { table: 'categories', order: 'id' },
  { table: 'category_rules', order: 'id' },
  { table: 'budgets', order: 'id' },
  { table: 'goals', order: 'id' },
  { table: 'debts', order: 'id' },
  { table: 'assets', order: 'id' },
  { table: 'debt_payments', order: 'id' },
  { table: 'recurring_tasks', order: 'id' },
  { table: 'recurring_execution_links', order: ['origin_task_id', 'occurrence_month'] },
  { table: 'planning_history', order: 'id' },
  { table: 'ir_dependent_counts', order: 'calendar_year' },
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
  { table: 'nfce_notas', order: 'id' },
  { table: 'shopping_product_alias_events', order: 'id' },
  { table: 'ai_usage', order: 'day' },
  // Grupos: o membro enxerga dados dos outros, mas a cópia leva só os do titular.
  // Não entram e-mails, nomes nem valores de outras pessoas, nem convites.
  { table: 'groups', order: 'id', columns: 'id, name, description, created_at, updated_at' },
  { table: 'group_members', order: 'group_id', columns: 'group_id, display_name, email, joined_at', ownerColumn: 'user_id' },
  {
    table: 'group_expenses', order: 'id', ownerColumn: 'payer_id',
    columns: 'id, group_id, description, total_cents, category, date, payer_display_name, split_method, created_at, updated_at',
  },
  {
    table: 'group_expense_shares', order: 'share_id', ownerColumn: 'user_id',
    columns: 'share_id, expense_id, display_name, amount_cents, paid, paid_at, group_expenses(group_id, description, category, date)',
  },
];

const EXPORT_CHUNK = 1000;

/** O identificador do usuário e o importHash nunca entram no arquivo exportado. */
const OMITTED_COLUMNS = new Set(['user_id', 'import_hash', 'normalized_sha256']);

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

async function readTable(
  client: Awaited<ReturnType<typeof bindPrivacyClient>>, uid: string, { table, order, columns = '*', ownerColumn }: ExportableTable,
): Promise<Record<string, unknown>[]> {
  const rows: Record<string, unknown>[] = [];
  for (let from = 0; ; from += EXPORT_CHUNK) {
    let query = client.from(table).select(columns);
    if (ownerColumn) query = query.eq(ownerColumn, uid);
    for (const column of typeof order === 'string' ? [order] : order) {
      query = query.order(column, { ascending: true });
    }
    const { data, error } = await query.range(from, from + EXPORT_CHUNK - 1);
    if (error) throw error;
    const chunk = (data ?? []) as unknown as Record<string, unknown>[];
    rows.push(...chunk.map(row => sanitizeExportRow(row, table)));
    if (chunk.length < EXPORT_CHUNK) return rows;
  }
}

const PAYROLL_COLLECTIONS = ['payroll_sources', 'payroll_monthly_records', 'payroll_rubric_entries'] as const;
const PAYROLL_UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const PAYROLL_PAGE_SIZE = 500;
type PayrollCollection = typeof PAYROLL_COLLECTIONS[number];
type PrivacyClient = Awaited<ReturnType<typeof bindPrivacyClient>>;

function payrollObject(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('payroll_export_shape_invalid');
  return value as Record<string, unknown>;
}

async function readPayrollManifest(client: PrivacyClient, uid: string) {
  const { data, error } = await client.rpc('payroll_copy_manifest', { p_expected_user_id: uid });
  if (error) throw error;
  const manifest = payrollObject(data);
  const rawCounts = payrollObject(manifest['counts']);
  const counts = PAYROLL_COLLECTIONS.map(table => {
    const count = rawCounts[table];
    if (typeof count !== 'number' || !Number.isSafeInteger(count) || count < 0) {
      throw new Error('payroll_export_count_invalid');
    }
    return [table, count] as const;
  });
  const version = manifest['copy_version'];
  if (counts.some(([, count]) => count > 0) ? typeof version !== 'string' || !PAYROLL_UUID.test(version) : version !== null) {
    throw new Error('payroll_export_version_invalid');
  }
  return { version: typeof version === 'string' ? version : null, counts };
}

async function readPayrollCollection(client: PrivacyClient, uid: string, table: PayrollCollection, count: number, version: string) {
  const rows: Record<string, unknown>[] = [];
  const isRubric = table === 'payroll_rubric_entries';
  let afterId: string | null = null;
  let afterLine: number | null = null;
  while (rows.length < count) {
    const { data, error } = await client.rpc('payroll_copy_page', {
      p_expected_user_id: uid, p_copy_version: version, p_collection: table,
      p_after_id: afterId, p_after_line: afterLine,
    });
    if (error) throw error;
    const page = payrollObject(data);
    const batch = page['rows'];
    if (page['copy_version'] !== version || !Array.isArray(batch)
        || batch.length !== Math.min(PAYROLL_PAGE_SIZE, count - rows.length)) {
      throw new Error('payroll_export_page_incomplete');
    }
    for (const item of batch) {
      const row = payrollObject(item);
      const id = row[isRubric ? 'record_id' : 'id'];
      const line = isRubric ? row['line_no'] : 0;
      if (typeof id !== 'string' || !PAYROLL_UUID.test(id) || typeof line !== 'number'
          || (isRubric && (!Number.isInteger(line) || line < 1 || line > 1000))
          || (afterId !== null && (id < afterId || (id === afterId && (!isRubric || line <= (afterLine ?? 0)))))) {
        throw new Error('payroll_export_cursor_invalid');
      }
      rows.push(sanitizeExportRow(row));
      afterId = id;
      afterLine = isRubric ? line : null;
    }
  }
  return rows;
}

// A folha é indivisível na cópia: nenhuma página parcial chega ao arquivo.
async function readPayrollExport(client: PrivacyClient, uid: string, collections: Record<string, unknown[]>, unavailable: string[]) {
  try {
    const manifest = await readPayrollManifest(client, uid);
    const { version, counts } = manifest;
    const verified: Partial<Record<PayrollCollection, unknown[]>> = {};
    for (const [table, count] of counts) {
      verified[table] = version !== null && count > 0 ? await readPayrollCollection(client, uid, table, count, version) : [];
    }
    if (version !== null) {
      const final = await readPayrollManifest(client, uid);
      if (final.version !== version || final.counts.some(([, count], index) => count !== counts[index]?.[1])) {
        throw new Error('payroll_export_changed');
      }
    }
    for (const table of PAYROLL_COLLECTIONS) collections[table] = verified[table] ?? [];
    return { sessionRejected: false, copyVersion: version };
  } catch (err) {
    for (const table of PAYROLL_COLLECTIONS) {
      collections[table] = [];
      unavailable.push(table);
    }
    return { sessionRejected: isSessionError(err), copyVersion: null };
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
  const { unavailableCollections, sessionRejected } = await exportWithBoundClient(uid, await bindPrivacyClient(uid));
  return { unavailableCollections, sessionRejected };
}

async function exportWithBoundClient(uid: string, client: Awaited<ReturnType<typeof bindPrivacyClient>>): Promise<UserExportResult & { payrollCopyVersion: string | null }> {
  const collections: Record<string, unknown[]> = {};
  const unavailableCollections: string[] = [];
  let sessionRejected = false;
  for (const source of EXPORTABLE_TABLES) {
    const { table } = source;
    try {
      collections[table] = await readTable(client, uid, source);
    } catch (err) {
      // Uma página que falha invalida a tabela inteira: nunca entregar só o começo.
      logSanitizedFirebaseError('data_export', err);
      collections[table] = [];
      unavailableCollections.push(table);
      if (isSessionError(err)) sessionRejected = true;
    }
  }
  const payroll = await readPayrollExport(client, uid, collections, unavailableCollections);
  const deliver = await prepareUserExport(uid, collections, unavailableCollections);
  await currentSessionToken(uid);
  deliver();
  return { unavailableCollections, sessionRejected: sessionRejected || payroll.sessionRejected, payrollCopyVersion: payroll.copyVersion };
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
  const { unavailableCollections, sessionRejected, payrollCopyVersion } = await exportWithBoundClient(uid, client);
  // Sessão vencida durante a cópia: pedir novo login, nunca oferecer "prosseguir".
  if (sessionRejected) throw new Error('REQUIRES_RECENT_LOGIN');
  // Mesmo um aceite genérico não deve sobrescrever a cópia da folha.
  if (unavailableCollections.some(table => PAYROLL_COLLECTIONS.some(payroll => payroll === table))) {
    throw new Error('PAYROLL_COPY_UNAVAILABLE');
  }
  const accepted = new Set(options.acceptMissingCollections ?? []);
  if (unavailableCollections.some((table) => !accepted.has(table))) {
    throw new ExportIncompleteError(unavailableCollections);
  }
  await currentSessionToken(uid);
  // Os arquivos saem antes da conta: depois dela, ninguém mais teria acesso
  // para apagá-los. Se o banco recusar a exclusão, eles voltam para o lugar.
  let restoreReceipts: () => Promise<void>;
  try {
    restoreReceipts = await takeAllReceipts(uid, client);
  } catch (err) {
    logSanitizedFirebaseError('data_delete_account', err);
    throw new Error('RECEIPTS_NOT_DELETED');
  }
  const { error } = await client.rpc('delete_my_account_with_payroll_copy', { p_expected_user_id: uid, p_copy_version: payrollCopyVersion });
  if (error) {
    try {
      await restoreReceipts();
    } catch (err) {
      logSanitizedFirebaseError('data_delete_account', err);
      throw new Error('RECEIPTS_NOT_RESTORED');
    }
    const code = (error as { code?: unknown }).code;
    if (code === 'QF401' || code === '42501' || code === 'PGRST301') throw new Error('REQUIRES_RECENT_LOGIN');
    // D1: valor em aberto em grupo compartilhado bloqueia a exclusão no banco.
    if (code === 'QF412') throw new Error('PAYROLL_COPY_OUTDATED');
    if (code === 'QF409') throw new Error('GROUP_OBLIGATIONS_OPEN');
    logSanitizedFirebaseError('data_delete_account', error);
    throw new Error('Não foi possível excluir a conta.');
  }
  // A conta removida foi a da sessão fixada. Não encerre a sessão global:
  // o navegador pode ter trocado de titular durante a chamada.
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
