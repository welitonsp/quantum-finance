import { useCallback, useMemo } from 'react';
import { useCategoryStoreSupabase } from './supabase/useCategoriesSupabase';
import {
  DEFAULT_CATEGORY_CATALOG, NEUTRAL_CATEGORY_COLOR, OTHER_GROUP, categoryGroupByKey, isCategoryGroupKey,
  type CategoryGroupKey,
} from '../shared/data/categoryCatalog';
import {
  normalizeCategoryName,
  userCategorySchema,
  type CategoryType,
  type UserCategory,
} from '../shared/schemas/categorySchemas';

interface UseCategoriesReturn {
  categories: UserCategory[];
  loading: boolean;
  error: Error | null;
  addCategory: (name: string, type?: CategoryType, groupKey?: CategoryGroupKey) => Promise<UserCategory>;
  updateCategory: (categoryId: string, data: Partial<Pick<UserCategory, 'name' | 'type' | 'color' | 'icon' | 'groupKey' | 'isActive'>>) => Promise<void>;
  deactivateCategory: (categoryId: string) => Promise<void>;
  /** Renomeia e leva o novo nome a lançamentos, recorrentes, regras e orçamentos. */
  renameCategory: (categoryId: string, newName: string) => Promise<CategoryMoveResult>;
  /** Desativa a categoria e move tudo que a usa para `moveTo`. Nada é apagado. */
  deleteCategory: (categoryId: string, moveTo: string) => Promise<CategoryMoveResult>;
}

/** Quantos registros acompanharam a mudança de nome (devolvido pelo servidor). */
export interface CategoryMoveResult {
  transactions: number;
  recurring: number;
  rules: number;
  challenges: number;
  budgets: number;
}

/** Campos gravados de uma categoria do usuário (sem id/uid/timestamps). */
export type CategoryWritePayload = Omit<UserCategory, 'id' | 'uid' | 'createdAt' | 'updatedAt'>;
export type CategoryPatch = Partial<Pick<UserCategory, 'name' | 'normalizedName' | 'type' | 'color' | 'icon' | 'groupKey' | 'isActive'>>;

/** Camada de armazenamento das categorias do usuário. */
export interface CategoryStore {
  userCategories: UserCategory[];
  loading: boolean;
  error: Error | null;
  /**
   * Grava e devolve o id. Se a categoria já existia (criada em outra aba), devolve
   * a categoria como está gravada, para o chamador usar o nome canônico.
   */
  insertCategory: (payload: CategoryWritePayload) => Promise<string | UserCategory>;
  patchCategory: (categoryId: string, patch: CategoryPatch) => Promise<void>;
  /** Renomeia no servidor, junto com tudo que usa o nome antigo (atômico). */
  renameCategoryEverywhere: (categoryId: string, name: string, normalizedName: string) => Promise<CategoryMoveResult>;
  /** Desativa no servidor e move tudo que a usa para `moveTo` (atômico). */
  deleteCategoryMovingTo: (categoryId: string, moveTo: string) => Promise<CategoryMoveResult>;
}

function defaultCategories(uid: string): UserCategory[] {
  return DEFAULT_CATEGORY_CATALOG.map((category) => {
    const group = categoryGroupByKey(category.group) ?? OTHER_GROUP;
    return {
      id: `default-${normalizeCategoryName(category.name).replace(/\s+/g, '-')}`,
      uid,
      name: category.name,
      normalizedName: normalizeCategoryName(category.name),
      type: category.type,
      color: group.color,
      icon: category.icon,
      groupKey: category.group,
      isDefault: true,
      isActive: true,
    };
  });
}

function sortCategories(categories: UserCategory[]): UserCategory[] {
  return [...categories].sort((a, b) =>
    a.name.localeCompare(b.name, 'pt-BR', { sensitivity: 'base' }),
  );
}

function mergeCategories(systemCategories: UserCategory[], userCategories: UserCategory[]): UserCategory[] {
  const byName = new Map<string, UserCategory>();
  systemCategories.forEach(category => byName.set(category.normalizedName, category));
  userCategories.forEach(category => {
    if (category.isActive) byName.set(category.normalizedName, category);
  });
  return sortCategories([...byName.values()].filter(category => category.isActive));
}

const useCategoryStore: (uid: string) => CategoryStore =
  useCategoryStoreSupabase;

export function useCategories(uid: string): UseCategoriesReturn {
  const systemCategories = useMemo(() => defaultCategories(uid), [uid]);
  const {
    userCategories, loading, error, insertCategory, patchCategory,
    renameCategoryEverywhere, deleteCategoryMovingTo,
  } = useCategoryStore(uid);

  const categories = useMemo(
    () => mergeCategories(systemCategories, userCategories),
    [systemCategories, userCategories],
  );

  const addCategory = useCallback(async (
    name: string,
    type: CategoryType = 'ambos',
    groupKey?: CategoryGroupKey,
  ): Promise<UserCategory> => {
    if (!uid) throw new Error('Usuário não autenticado.');

    const trimmedName = name.trim().replace(/\s+/g, ' ');
    if (!trimmedName) throw new Error('Informe um nome para a categoria.');

    const normalizedName = normalizeCategoryName(trimmedName);
    const existing = categories.find(category => category.normalizedName === normalizedName);
    if (existing) return existing;

    const payload: CategoryWritePayload = {
      name: trimmedName,
      normalizedName,
      type,
      color: NEUTRAL_CATEGORY_COLOR,
      icon: '•',
      ...(groupKey && isCategoryGroupKey(groupKey) ? { groupKey } : {}),
      isDefault: false,
      isActive: true,
    };

    const parsed = userCategorySchema.safeParse({ id: '', uid, ...payload });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Categoria inválida.');

    const created = await insertCategory(payload);
    if (typeof created !== 'string') return created;
    return {
      ...parsed.data,
      id: created,
    };
  }, [categories, insertCategory, uid]);

  const updateCategory = useCallback(async (
    categoryId: string,
    data: Partial<Pick<UserCategory, 'name' | 'type' | 'color' | 'icon' | 'groupKey' | 'isActive'>>,
  ): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const existing = categories.find(category => category.id === categoryId);
    if (!existing) throw new Error('Categoria não encontrada.');
    if (existing.isDefault) throw new Error('Categorias padrão não podem ser editadas nesta tela.');

    const payload: CategoryPatch = {};
    if (data.name !== undefined) {
      const trimmedName = data.name.trim().replace(/\s+/g, ' ');
      if (!trimmedName) throw new Error('Informe um nome para a categoria.');
      const normalizedName = normalizeCategoryName(trimmedName);
      const duplicate = categories.find(category =>
        category.id !== categoryId && category.normalizedName === normalizedName,
      );
      if (duplicate) throw new Error('Essa categoria já existe.');
      payload.name = trimmedName;
      payload.normalizedName = normalizedName;
    }
    if (data.type !== undefined) payload.type = data.type;
    if (data.color !== undefined) payload.color = data.color;
    if (data.icon !== undefined) payload.icon = data.icon;
    if (data.groupKey !== undefined) {
      if (!isCategoryGroupKey(data.groupKey)) throw new Error('Grupo inválido.');
      payload.groupKey = data.groupKey;
    }
    if (data.isActive !== undefined) payload.isActive = data.isActive;

    await patchCategory(categoryId, payload);
  }, [categories, patchCategory, uid]);

  const deactivateCategory = useCallback(async (categoryId: string): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const existing = categories.find(category => category.id === categoryId);
    if (!existing) throw new Error('Categoria não encontrada.');
    if (existing.isDefault) throw new Error('Categorias padrão não podem ser desativadas.');

    await patchCategory(categoryId, { isActive: false });
  }, [categories, patchCategory, uid]);

  const renameCategory = useCallback(async (categoryId: string, newName: string): Promise<CategoryMoveResult> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const existing = categories.find(category => category.id === categoryId);
    if (!existing) throw new Error('Categoria não encontrada.');
    if (existing.isDefault) throw new Error('Categorias padrão não podem ser renomeadas.');

    const trimmedName = newName.trim().replace(/\s+/g, ' ');
    if (!trimmedName) throw new Error('Informe um nome para a categoria.');
    const normalizedName = normalizeCategoryName(trimmedName);
    if (!normalizedName) throw new Error('Use letras ou números no nome.');
    const duplicate = categories.find(category =>
      category.id !== categoryId && category.normalizedName === normalizedName,
    );
    if (duplicate) throw new Error('Essa categoria já existe.');
    const parsed = userCategorySchema.safeParse({ ...existing, name: trimmedName, normalizedName });
    if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? 'Nome inválido.');

    return renameCategoryEverywhere(categoryId, trimmedName, normalizedName);
  }, [categories, renameCategoryEverywhere, uid]);

  const deleteCategory = useCallback(async (categoryId: string, moveTo: string): Promise<CategoryMoveResult> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const existing = categories.find(category => category.id === categoryId);
    if (!existing) throw new Error('Categoria não encontrada.');
    if (existing.isDefault) throw new Error('Categorias padrão não podem ser excluídas.');
    const target = categories.find(category => category.name === moveTo);
    if (!target) throw new Error('Escolha para qual categoria mover os lançamentos.');
    if (target.id === categoryId) throw new Error('Escolha outra categoria de destino.');

    return deleteCategoryMovingTo(categoryId, target.name);
  }, [categories, deleteCategoryMovingTo, uid]);

  return {
    categories,
    loading,
    error,
    addCategory,
    updateCategory,
    deactivateCategory,
    renameCategory,
    deleteCategory,
  };
}
