// Restaura, pela tela, o arquivo baixado em Privacidade. Só repõe o que falta:
// a função do banco ignora linhas que já existem, então repetir não duplica.
import { getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';

/** Ordem das dependências: contas e cartões antes dos lançamentos que os citam. */
export const RESTORABLE_TABLES = [
  'accounts', 'credit_cards', 'categories', 'category_rules', 'budgets', 'goals', 'debts', 'assets',
  'recurring_tasks', 'transactions', 'recurring_execution_links', 'debt_payments', 'account_reconciliations',
  'ir_dependent_counts', 'score_history', 'challenges', 'shopping_lists', 'price_observations', 'nfce_tributos',
  'nfce_notas',
] as const;
export type RestorableTable = typeof RESTORABLE_TABLES[number];

export const MAX_COPY_BYTES = 60 * 1024 * 1024;
const RESTORE_CHUNK = 500;

export interface CopyPlan {
  exportedAt: Date | null;
  /** O arquivo foi baixado por esta mesma conta. */
  sameAccount: boolean;
  tables: Array<{ table: RestorableTable; rows: Array<Record<string, unknown>> }>;
  /** Coleções com dados no arquivo que o app não repõe. */
  notRestored: string[];
  /** Coleções que já faltavam quando a cópia foi baixada. */
  missingInCopy: string[];
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** Lê o arquivo sem gravar nada. Lança erro com texto pronto para a tela. */
export function parseCopy(content: string, uidHash: string): CopyPlan {
  let file: unknown;
  try {
    file = JSON.parse(content);
  } catch {
    throw new Error('Este arquivo não é uma cópia baixada pelo app.');
  }
  if (!isRecord(file) || file['purpose'] !== 'data_portability' || !isRecord(file['collections'])) {
    throw new Error('Este arquivo não é uma cópia baixada pelo app.');
  }
  if (file['formatVersion'] !== 1) throw new Error('Esta cópia é de uma versão que o app ainda não sabe restaurar.');

  const collections = file['collections'];
  const tables: CopyPlan['tables'] = [];
  for (const table of RESTORABLE_TABLES) {
    const rows = collections[table];
    if (rows === undefined) continue;
    if (!Array.isArray(rows) || !rows.every(isRecord)) throw new Error('O arquivo está incompleto ou foi alterado.');
    if (rows.length > 0) tables.push({ table, rows });
  }
  if (tables.length === 0) throw new Error('Esta cópia não tem dados que o app possa restaurar.');

  const restorable = new Set<string>(RESTORABLE_TABLES);
  const exportedAt = typeof file['exportedAt'] === 'string' ? new Date(file['exportedAt']) : null;
  const missing = file['unavailableCollections'];
  return {
    exportedAt: exportedAt && !Number.isNaN(exportedAt.getTime()) ? exportedAt : null,
    sameAccount: file['uid_hash'] === uidHash,
    tables,
    notRestored: Object.entries(collections)
      .filter(([name, rows]) => !restorable.has(name) && Array.isArray(rows) && rows.length > 0).map(([name]) => name),
    missingInCopy: Array.isArray(missing) ? missing.filter((name): name is string => typeof name === 'string') : [],
  };
}

export interface RestoreProgress { done: number; total: number }
export type RestoredCounts = Partial<Record<RestorableTable, number>>;

/** Parou no meio: `restored` diz o que já voltou. Repetir continua de onde faltou. */
export class RestoreIncompleteError extends Error {
  constructor(readonly table: RestorableTable, readonly restored: RestoredCounts) {
    super('RESTORE_INCOMPLETE');
    this.name = 'RestoreIncompleteError';
  }
}

export async function restoreCopySupabase(
  uid: string, plan: CopyPlan, onProgress?: (progress: RestoreProgress) => void,
): Promise<RestoredCounts> {
  const total = plan.tables.reduce((sum, { rows }) => sum + rows.length, 0);
  const restored: RestoredCounts = {};
  let done = 0;
  for (const { table, rows } of plan.tables) {
    for (let start = 0; start < rows.length; start += RESTORE_CHUNK) {
      const chunk = rows.slice(start, start + RESTORE_CHUNK);
      const { data: { session } } = await getSupabase().auth.getSession();
      if (session?.user.id !== uid) throw new RestoreIncompleteError(table, restored);
      const { data, error } = await getSupabase().rpc('restore_copy_rows', { p_table: table, p_rows: chunk });
      if (error || typeof data !== 'number') {
        logSanitizedFirebaseError('data_restore', error ?? new Error('resposta inválida'));
        throw new RestoreIncompleteError(table, restored);
      }
      restored[table] = (restored[table] ?? 0) + data;
      done += chunk.length;
      onProgress?.({ done, total });
    }
  }
  return restored;
}
