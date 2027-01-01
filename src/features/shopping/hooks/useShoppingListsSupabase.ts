// Listas de compras no Supabase (tabela public.shopping_lists, itens em jsonb).
import { useCallback } from 'react';
import { getSupabase } from '../../../shared/api/supabase/client';
import { logSanitizedFirebaseError, type FirebaseErrorOperation } from '../../../shared/lib/firebaseErrorHandling';
import type { ShoppingList, ShoppingListItem } from '../../../shared/types/shopping';
import { shoppingListCreateSchema, shoppingListItemCheckSchema } from '../../../shared/schemas/shoppingSchemas';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';
import { useSupabaseTable } from '../../../hooks/supabase/useSupabaseTable';
import {
  applyCheck, applyRemove, buildItem, deriveList, ListConflictError,
  type CheckItemPayload, type DerivedList, type NewItemFields, type NewListInput, type UseShoppingListsReturn,
} from './shoppingListItems';

export interface ShoppingListRow {
  id: string;
  user_id: string;
  name: string | null;
  scheduled_date: string | null;
  estimated_total_cents: number | string | null;
  actual_total_cents: number | string | null;
  status: string | null;
  linked_transaction_id: string | null;
  items: unknown;
  created_at: string | null;
  updated_at: string | null;
}

/** Toda edição de itens grava juntos os itens, os dois totais e a situação. */
function derivedColumns(list: DerivedList): Record<string, unknown> {
  return {
    items: list.items,
    estimated_total_cents: list.estimatedTotalCents,
    actual_total_cents: list.actualTotalCents,
    status: list.status,
  };
}

/** Cada volta perdida é outra gravação que entrou; oito já é muita gente na mesma lista. */
const MAX_ATTEMPTS = 8;
const UNIQUE_VIOLATION = '23505';

const STATUSES: ReadonlySet<string> = new Set(['open', 'in_progress', 'done']);

export function mapShoppingListRow(row: ShoppingListRow): ShoppingList {
  const list: ShoppingList = {
    id: row.id,
    uid: row.user_id,
    name: row.name ?? '',
    estimatedTotalCents: centsFromBigint(row.estimated_total_cents),
    status: row.status && STATUSES.has(row.status) ? (row.status as ShoppingList['status']) : 'open',
    items: Array.isArray(row.items) ? (row.items as ShoppingListItem[]) : [],
    createdAt: row.created_at ?? '',
    updatedAt: row.updated_at ?? '',
    schemaVersion: 1,
  };
  if (row.scheduled_date) list.scheduledDate = row.scheduled_date;
  if (row.actual_total_cents !== null && row.actual_total_cents !== undefined) {
    list.actualTotalCents = centsFromBigint(row.actual_total_cents);
  }
  if (row.linked_transaction_id) list.linkedTransactionId = row.linked_transaction_id;
  return list;
}

const SHOPPING_OPTIONS = {
  table: 'shopping_lists',
  columns: 'id, user_id, name, scheduled_date, estimated_total_cents, actual_total_cents, status, linked_transaction_id, items, created_at, updated_at',
  orderBy: 'created_at',
  ascending: false,
  map: mapShoppingListRow,
  loadOp: 'shopping_lists_load',
} as const;

function fail(op: FirebaseErrorOperation, error: unknown, message: string): never {
  logSanitizedFirebaseError(op, error);
  throw new Error(message);
}

export function useShoppingListsSupabase(uid: string): UseShoppingListsReturn {
  const { items: lists, loading, refresh } = useSupabaseTable<ShoppingListRow, ShoppingList>(uid, SHOPPING_OPTIONS);

  const updateList = useCallback(async (listId: string, cols: Record<string, unknown>): Promise<void> => {
    const { error } = await getSupabase().from('shopping_lists').update(cols).eq('id', listId);
    if (error) fail('shopping_list_update', error, 'Não foi possível atualizar a lista.');
    await refresh();
  }, [refresh]);

  /**
   * Muda os itens só se a lista ainda for a que foi lida (`updated_at` é a versão, trocada
   * pelo banco a cada gravação). Se outro toque ou outro aparelho gravou antes, lê de novo e
   * refaz o mesmo pedido sobre a lista atual: nenhum dos dois se perde.
   */
  const changeItems = useCallback(async (listId: string, change: (items: ShoppingListItem[]) => DerivedList): Promise<void> => {
    try {
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt += 1) {
        const { data, error } = await getSupabase()
          .from('shopping_lists').select('items, updated_at').eq('id', listId).maybeSingle();
        if (error) fail('shopping_list_update', error, 'Não foi possível atualizar a lista.');
        if (!data) throw new ListConflictError('Esta lista foi excluída.');
        const row = data as Pick<ShoppingListRow, 'items' | 'updated_at'>;
        const next = change(Array.isArray(row.items) ? (row.items as ShoppingListItem[]) : []);
        const saved = await getSupabase().from('shopping_lists').update(derivedColumns(next))
          .eq('id', listId).eq('updated_at', row.updated_at ?? '').select('id').maybeSingle();
        if (saved.error) fail('shopping_list_update', saved.error, 'Não foi possível atualizar a lista.');
        if (saved.data) return;
      }
      throw new ListConflictError('A lista está mudando em outro aparelho. Tente de novo.');
    } finally {
      // Também no conflito: a tela precisa mostrar o que o outro aparelho gravou.
      await refresh();
    }
  }, [refresh]);

  const createList = useCallback(async ({ id, name, scheduledDate, items }: NewListInput): Promise<string> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    // A lista inteira é conferida antes de gravar: entra completa ou não entra.
    const parsed = shoppingListCreateSchema.parse({
      name: name.trim(),
      scheduledDate,
      estimatedTotalCents: 0,
      status: 'open',
      items,
    });
    const cols = {
      name: parsed.name,
      scheduled_date: parsed.scheduledDate ?? null,
      ...derivedColumns(deriveList(parsed.items.map((item) => buildItem(item as NewItemFields)))),
    };
    const { error } = await getSupabase().from('shopping_lists').insert({ id, ...cols });
    if (error && error.code !== UNIQUE_VIOLATION) fail('shopping_list_create', error, 'Não foi possível criar a lista.');
    if (error) {
      // A tentativa anterior gravou e só a resposta se perdeu: vale o que está no formulário
      // agora, mas só se ninguém mexeu na lista desde que ela nasceu (marcou, tirou item).
      const { data, error: readError } = await getSupabase()
        .from('shopping_lists').select('created_at, updated_at').eq('id', id).maybeSingle();
      if (readError) fail('shopping_list_create', readError, 'Não foi possível criar a lista.');
      const saved = data as Pick<ShoppingListRow, 'created_at' | 'updated_at'> | null;
      if (saved?.updated_at && saved.updated_at === saved.created_at) {
        const retry = await getSupabase().from('shopping_lists').update(cols).eq('id', id).eq('updated_at', saved.updated_at);
        if (retry.error) fail('shopping_list_create', retry.error, 'Não foi possível criar a lista.');
      }
    }
    await refresh();
    return id;
  }, [uid, refresh]);

  const deleteList = useCallback(async (listId: string): Promise<void> => {
    const { error } = await getSupabase().from('shopping_lists').delete().eq('id', listId);
    if (error) fail('shopping_list_delete', error, 'Não foi possível excluir a lista.');
    await refresh();
  }, [refresh]);

  const checkItem = useCallback(async (listId: string, itemId: string, payload: CheckItemPayload): Promise<void> => {
    const parsed = shoppingListItemCheckSchema.parse(payload);
    await changeItems(listId, (items) => applyCheck({ items }, itemId, parsed));
  }, [changeItems]);

  const removeItem = useCallback(async (listId: string, itemId: string): Promise<void> => {
    const seen = lists.find((l) => l.id === listId)?.items.find((it) => it.id === itemId);
    await changeItems(listId, (items) => applyRemove({ items }, itemId, seen?.checked ?? false));
  }, [lists, changeItems]);

  /** Só para listas antigas: hoje a situação já sai dos itens a cada marcação. */
  const finishList = useCallback((listId: string) => changeItems(listId, (items) => {
    const next = deriveList(items);
    if (next.status !== 'done') throw new ListConflictError('Ainda há item por comprar nesta lista.');
    return next;
  }), [changeItems]);

  const linkTransaction = useCallback(
    (listId: string, transactionId: string) => updateList(listId, { linked_transaction_id: transactionId }),
    [updateList],
  );

  return { lists, loading, createList, deleteList, checkItem, removeItem, finishList, linkTransaction };
}
