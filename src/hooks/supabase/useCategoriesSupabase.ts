// Categorias do usuário no Supabase (tabela public.categories).
// As categorias padrão do sistema continuam só no app (useCategories);
// aqui ficam apenas as criadas pelo usuário.
import { useCallback, useEffect, useMemo } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { userCategorySchema, type UserCategory } from '../../shared/schemas/categorySchemas';
import type { CategoryMoveResult, CategoryPatch, CategoryStore, CategoryWritePayload } from '../useCategories';
import { useSupabaseTable } from './useSupabaseTable';

export interface CategoryRow {
  id: string;
  name: string | null;
  normalized_name: string | null;
  type: string | null;
  color: string | null;
  icon: string | null;
  group_key?: string | null;
  is_default: boolean | null;
  is_active: boolean | null;
}

/** Linha do banco → categoria validada pelo mesmo schema do app (inválida vira null). */
export function mapCategoryRow(row: CategoryRow, uid: string): UserCategory | null {
  const candidate: Record<string, unknown> = {
    id: row.id,
    uid,
    name: row.name ?? '',
    normalizedName: row.normalized_name ?? '',
    type: row.type,
    color: row.color ?? '',
    isDefault: row.is_default === true,
    isActive: row.is_active !== false,
  };
  if (row.icon) candidate['icon'] = row.icon;
  if (row.group_key) candidate['groupKey'] = row.group_key;
  const parsed = userCategorySchema.safeParse(candidate);
  return parsed.success ? parsed.data : null;
}

const FIELD_TO_COLUMN: Record<keyof CategoryWritePayload, string> = {
  name: 'name',
  normalizedName: 'normalized_name',
  type: 'type',
  color: 'color',
  icon: 'icon',
  groupKey: 'group_key',
  isDefault: 'is_default',
  isActive: 'is_active',
};

/** Campos do app → colunas do banco (só os informados). */
export function toCategoryColumns(data: CategoryPatch | CategoryWritePayload): Record<string, unknown> {
  const cols: Record<string, unknown> = {};
  for (const [field, column] of Object.entries(FIELD_TO_COLUMN)) {
    const value = (data as Record<string, unknown>)[field];
    if (value !== undefined) cols[column] = value;
  }
  return cols;
}

const DUPLICATE = '23505';

/** Resposta das RPCs rename_category/delete_category → contagens (ausente vira 0). */
export function toMoveResult(data: unknown): CategoryMoveResult {
  const obj = (data && typeof data === 'object' ? data : {}) as Record<string, unknown>;
  const count = (key: string): number => {
    const value = obj[key];
    return typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0;
  };
  return {
    transactions: count('transactions'),
    recurring: count('recurring'),
    rules: count('rules'),
    challenges: count('challenges'),
    budgets: count('budgets'),
  };
}

export function useCategoryStoreSupabase(uid: string): CategoryStore {
  const options = useMemo(() => ({
    table: 'categories',
    // '*' em vez da lista: o app novo funciona antes e depois da coluna group_key existir.
    columns: '*',
    orderBy: 'name',
    map: (row: CategoryRow) => mapCategoryRow(row, uid),
    loadOp: 'categories_load' as const,
  }), [uid]);
  const { items, loading, error, refresh, refreshEverywhere: refreshTab } = useSupabaseTable<CategoryRow, UserCategory | null>(uid, options);
  // Outras abas recebem só o sinal. Nomes e valores continuam protegidos pela RLS.
  const signal = 'quantum:categories:' + uid;
  useEffect(() => {
    if (!uid || typeof window === 'undefined') return;
    const reload = (event: StorageEvent) => {
      if (event.key === signal && event.newValue === 'changed') void refresh();
    };
    window.addEventListener('storage', reload);
    return () => window.removeEventListener('storage', reload);
  }, [uid, signal, refresh]);
  const refreshEverywhere = useCallback(async () => {
    try {
      window.localStorage.setItem(signal, 'changed');
      window.localStorage.removeItem(signal);
    } catch {
      // Armazenamento restrito: permanecem o aviso local, Realtime e retorno à aba.
    }
    await refreshTab();
  }, [signal, refreshTab]);
  const userCategories = useMemo(
    () => items.filter((c): c is UserCategory => c !== null),
    [items],
  );

  const insertCategory = useCallback(async (payload: CategoryWritePayload): Promise<string | UserCategory> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const db = getSupabase();
    const { data, error } = await db.from('categories').insert(toCategoryColumns(payload)).select('id').single();
    if (!error && data) {
      // Avisa também as outras telas abertas (Movimentações, formulário etc.).
      await refreshEverywhere();
      return (data as { id: string }).id;
    }
    if ((error as { code?: string } | null)?.code !== DUPLICATE) {
      logSanitizedFirebaseError('category_create', error);
      throw new Error('Não foi possível criar a categoria.');
    }

    // Nome já existe para o usuário (nome único no banco).
    // Desativada: reativa a mesma linha com os dados novos.
    const { data: revived, error: reviveError } = await db
      .from('categories')
      .update(toCategoryColumns(payload))
      .eq('normalized_name', payload.normalizedName)
      .eq('is_active', false)
      .select('id');
    if (reviveError) {
      logSanitizedFirebaseError('category_create', reviveError);
      throw new Error('Não foi possível criar a categoria.');
    }
    const revivedId = (revived as Array<{ id: string }> | null)?.[0]?.id;
    if (revivedId) {
      await refreshEverywhere();
      return revivedId;
    }

    // Ativa (criada em outra aba): reaproveita sem alterar o que já foi salvo e
    // devolve a categoria como está no banco (o nome gravado pode diferir em caixa).
    const { data: existing } = await db
      .from('categories')
      .select('*')
      .eq('normalized_name', payload.normalizedName)
      .maybeSingle();
    await refreshEverywhere();
    const stored = existing ? mapCategoryRow(existing as CategoryRow, uid) : null;
    if (stored) return stored;
    throw new Error('Não foi possível criar a categoria.');
  }, [uid, refreshEverywhere]);

  const patchCategory = useCallback(async (categoryId: string, patch: CategoryPatch): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { error } = await getSupabase()
      .from('categories')
      .update(toCategoryColumns(patch))
      .eq('id', categoryId);
    if (error) {
      logSanitizedFirebaseError('category_update', error);
      throw new Error((error as { code?: string }).code === DUPLICATE
        ? 'Essa categoria já existe.'
        : 'Não foi possível atualizar a categoria.');
    }
    await refreshEverywhere();
  }, [uid, refreshEverywhere]);

  const renameCategoryEverywhere = useCallback(async (
    categoryId: string,
    name: string,
    normalizedName: string,
  ): Promise<CategoryMoveResult> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { data, error } = await getSupabase().rpc('rename_category', {
      p_id: categoryId, p_name: name, p_normalized_name: normalizedName,
    });
    if (error) {
      logSanitizedFirebaseError('category_update', error);
      throw new Error((error as { code?: string }).code === DUPLICATE
        ? 'Essa categoria já existe.'
        : 'Não foi possível renomear a categoria.');
    }
    await refreshEverywhere();
    return toMoveResult(data);
  }, [uid, refreshEverywhere]);

  const deleteCategoryMovingTo = useCallback(async (
    categoryId: string,
    moveTo: string,
  ): Promise<CategoryMoveResult> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { data, error } = await getSupabase().rpc('delete_category', {
      p_id: categoryId, p_move_to: moveTo,
    });
    if (error) {
      logSanitizedFirebaseError('category_update', error);
      throw new Error('Não foi possível excluir a categoria.');
    }
    await refreshEverywhere();
    return toMoveResult(data);
  }, [uid, refreshEverywhere]);

  return {
    userCategories, loading, error, insertCategory, patchCategory,
    renameCategoryEverywhere, deleteCategoryMovingTo,
  };
}
