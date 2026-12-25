// src/hooks/supabase/recurringOneTouchSupabase.ts
// "Ações de 1 toque": depois que o Agente lança a conta, marca a recorrente como
// paga no mês. No Supabase last_executed_month é do servidor, então a marca (e o
// is_recurring da transação criada, com origem 'ai') vai pela RPC
// mark_recurring_executed, que confere dono, transação e janela de mês.
import { getSupabase } from '../../shared/api/supabase/client';

export async function markRecurringExecutedSupabase(
  taskId: string,
  transactionId: string,
  month: string,
): Promise<void> {
  const { error } = await getSupabase().rpc('mark_recurring_executed', {
    p_task_id: taskId,
    p_transaction_id: transactionId,
    p_month: month,
  });
  if (error) {
    throw Object.assign(new Error('Não foi possível marcar a recorrente como paga.'), {
      code: error.code === 'P0002' ? 'not-found' : error.code === '22023' ? 'invalid-argument' : 'internal',
    });
  }
}

/** Etiqueta gravada no Diário de Decisões: liga a confirmação à recorrente e ao mês. */
export function occurrenceRef(taskId: string, month: string): string {
  return `recurring:${taskId}:${month}`;
}

export interface OccurrenceRecord {
  /** Lançamento já criado por uma confirmação anterior e ainda ativo. */
  transactionId: string | null;
  /** Quantas confirmações já foram gravadas para o mesmo mês. */
  attempts: number;
}

/**
 * Procura no servidor o que já foi confirmado, em qualquer aparelho. Falha na
 * leitura lança erro: sem essa resposta não é seguro registrar de novo.
 */
export async function readRegisteredOccurrences(refs: readonly string[]): Promise<Map<string, OccurrenceRecord>> {
  const found = new Map<string, OccurrenceRecord>();
  if (refs.length === 0) return found;
  const failure = () => Object.assign(new Error('Não foi possível conferir registros anteriores.'), { code: 'unavailable' });

  const decisions = await getSupabase().from('ai_decisions').select('snapshot_ref, result').in('snapshot_ref', [...refs]);
  if (decisions.error) throw failure();
  const rows = (decisions.data ?? []) as Array<{ snapshot_ref: string; result: { id?: unknown } | null }>;
  const ids = rows.flatMap(({ result }) => (typeof result?.id === 'string' ? [result.id] : []));
  if (ids.length === 0) return found;

  const live = await getSupabase().from('transactions').select('id').in('id', ids).is('deleted_at', null);
  if (live.error) throw failure();
  const liveIds = new Set((live.data ?? []).map(({ id }) => id as string));
  for (const { snapshot_ref: ref, result } of rows) {
    const id = result?.id;
    const previous = found.get(ref);
    found.set(ref, {
      transactionId: previous?.transactionId ?? (typeof id === 'string' && liveIds.has(id) ? id : null),
      attempts: (previous?.attempts ?? 0) + 1,
    });
  }
  return found;
}

/**
 * Chave de idempotência sempre igual para a mesma pessoa, recorrente, mês e
 * tentativa. O servidor devolve o lançamento existente quando a chave se
 * repete, então recarregar a página ou confirmar em outro aparelho não duplica.
 * `attempts` muda a chave só depois que um lançamento anterior foi excluído.
 */
export async function occurrenceKeySupabase(uid: string, ref: string, attempts: number): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([uid, ref, attempts])));
  const hex = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  // O servidor aceita apenas o formato de UUID v4.
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
