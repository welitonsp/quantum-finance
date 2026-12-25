import { act, renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    userCategories: [] as UserCategory[], loading: false, error: null,
    insertCategory: vi.fn(), patchCategory: vi.fn(), renameCategoryEverywhere: vi.fn(), deleteCategoryMovingTo: vi.fn(),
  },
}));
vi.mock('./supabase/useCategoriesSupabase', () => ({ useCategoryStoreSupabase: () => store }));

import { useCategories } from './useCategories';
import type { UserCategory } from '../shared/schemas/categorySchemas';

const catDoc = (id: string, data: Record<string, unknown>) => ({ id, ...data }) as unknown as UserCategory;
function withUserCats(categories: UserCategory[]) { store.userCategories = categories; }

const pet = (over: Record<string, unknown> = {}) => ({
  name: 'Pets', normalizedName: 'pets', type: 'saida', color: '#111827',
  isDefault: false, isActive: true, ...over,
});

beforeEach(() => {
  vi.clearAllMocks();
  store.insertCategory.mockResolvedValue('new-cat');
  withUserCats([]);
});

describe('useCategories — carregamento e merge', () => {
  it('sem uid: só categorias de sistema, ordenadas e ativas', () => {
    const { result } = renderHook(() => useCategories(''));
    expect(result.current.loading).toBe(false);
    expect(result.current.categories.length).toBeGreaterThan(0);
    expect(result.current.categories.every(c => c.isActive)).toBe(true);
    // ordenação alfabética pt-BR
    const names = result.current.categories.map(c => c.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' })));
  });

  it('mescla categorias do usuário (ativa inclui, inativa exclui)', () => {
    withUserCats([
      catDoc('u1', pet({ name: 'Pets', normalizedName: 'pets' })),
      catDoc('u2', pet({ name: 'Oculta', normalizedName: 'oculta', isActive: false })),
    ]);
    const { result } = renderHook(() => useCategories('u1'));
    expect(result.current.loading).toBe(false);
    const norms = result.current.categories.map(c => c.normalizedName);
    expect(norms).toContain('pets');
    expect(norms).not.toContain('oculta');
  });
});

describe('useCategories — addCategory', () => {
  it('lança sem uid ou com nome vazio', async () => {
    const { result } = renderHook(() => useCategories(''));
    await expect(result.current.addCategory('Pets')).rejects.toThrow(/autenticado/);

    const { result: r2 } = renderHook(() => useCategories('u1'));
    await expect(r2.current.addCategory('   ')).rejects.toThrow(/nome/);
  });

  it('deduplica: nome de categoria existente retorna a existente sem gravar', async () => {
    const { result } = renderHook(() => useCategories('u1'));
    const created = await result.current.addCategory('Alimentação', 'saida');
    expect(created.normalizedName).toBe('alimentacao');
    expect(store.insertCategory).not.toHaveBeenCalled();
  });

  it('cria nova categoria e retorna com id gerado', async () => {
    const { result } = renderHook(() => useCategories('u1'));
    let created!: Awaited<ReturnType<typeof result.current.addCategory>>;
    await act(async () => { created = await result.current.addCategory('Academia', 'saida'); });
    expect(store.insertCategory).toHaveBeenCalledTimes(1);
    expect(created.id).toBe('new-cat');
    expect(created.name).toBe('Academia');
  });
});

describe('useCategories — updateCategory / deactivateCategory', () => {
  it('updateCategory rejeita default, inexistente e duplicata; aceita rename válido', async () => {
    withUserCats([
      catDoc('u-pets', pet({ name: 'Pets', normalizedName: 'pets' })),
      catDoc('u-viagem', pet({ name: 'Viagem', normalizedName: 'viagem' })),
    ]);
    const { result } = renderHook(() => useCategories('u1'));

    // default (id começa com "default-")
    await expect(result.current.updateCategory('default-alimentacao', { name: 'X' })).rejects.toThrow(/padrão/);
    // inexistente
    await expect(result.current.updateCategory('nope', { name: 'X' })).rejects.toThrow(/não encontrada/);
    // duplicata (renomear Pets para "Viagem")
    await expect(result.current.updateCategory('u-pets', { name: 'Viagem' })).rejects.toThrow(/já existe/);

    // rename válido
    await act(async () => { await result.current.updateCategory('u-pets', { name: 'Animais', color: '#abc123' }); });
    expect(store.patchCategory).toHaveBeenCalledTimes(1);
  });

  it('updateCategory rejeita nome vazio e persiste type/icon/isActive', async () => {
    withUserCats([catDoc('u-pets', pet())]);
    const { result } = renderHook(() => useCategories('u1'));

    await expect(result.current.updateCategory('u-pets', { name: '   ' })).rejects.toThrow(/nome/);

    await act(async () => {
      await result.current.updateCategory('u-pets', { type: 'entrada', icon: '🐾', isActive: true });
    });
    expect(store.patchCategory).toHaveBeenCalledWith(
      'u-pets',
      expect.objectContaining({ type: 'entrada', icon: '🐾', isActive: true }),
    );
  });

  it('mutações sem uid lançam; deactivate inexistente lança', async () => {
    const { result: r0 } = renderHook(() => useCategories(''));
    await expect(r0.current.updateCategory('x', {})).rejects.toThrow(/autenticado/);
    await expect(r0.current.deactivateCategory('x')).rejects.toThrow(/autenticado/);

    const { result } = renderHook(() => useCategories('u1'));
    await expect(result.current.deactivateCategory('nope')).rejects.toThrow(/não encontrada/);
  });

  it('deactivateCategory rejeita default e desativa categoria do usuário', async () => {
    withUserCats([catDoc('u-pets', pet())]);
    const { result } = renderHook(() => useCategories('u1'));

    await expect(result.current.deactivateCategory('default-alimentacao')).rejects.toThrow(/padrão/);
    await act(async () => { await result.current.deactivateCategory('u-pets'); });
    expect(store.patchCategory).toHaveBeenCalledWith('u-pets', expect.objectContaining({ isActive: false }));
  });
});

describe('useCategories — renomear e excluir', () => {
  it('recusa categoria padrão, nome repetido e destino inválido antes de gravar', async () => {
    withUserCats([catDoc('c1', pet()), catDoc('c2', pet({ name: 'Academia', normalizedName: 'academia' }))]);
    const { result } = renderHook(() => useCategories('u1'));
    const diversos = result.current.categories.find(c => c.name === 'Diversos');
    await expect(result.current.renameCategory(diversos?.id ?? '', 'Outra')).rejects.toThrow(/padrão/);
    await expect(result.current.deleteCategory(diversos?.id ?? '', 'Pets')).rejects.toThrow(/padrão/);
    await expect(result.current.renameCategory('c1', '  academia ')).rejects.toThrow('Essa categoria já existe.');
    await expect(result.current.renameCategory('c1', '   ')).rejects.toThrow(/Informe/);
    await expect(result.current.deleteCategory('c1', 'Não existe')).rejects.toThrow(/Escolha/);
    await expect(result.current.deleteCategory('c1', 'Pets')).rejects.toThrow(/outra categoria/);
  });
});
