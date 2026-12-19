import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const calls: Array<{ op: string; args: unknown[] }> = [];
let selectResult: { data: unknown; error: unknown } = { data: [], error: null };
let writeResult: { data: unknown; error: unknown } = { data: { id: 'new-id' }, error: null };
/** Respostas de escrita em ordem (quando vazio, usa writeResult). */
let writeQueue: Array<{ data: unknown; error: unknown }> = [];
const nextWrite = () => Promise.resolve(writeQueue.shift() ?? writeResult);

function builder() {
  const b: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => { calls.push({ op, args }); return b; };
  b['select'] = record('select');
  b['insert'] = record('insert');
  b['update'] = record('update');
  b['eq'] = record('eq');
  b['order'] = (...args: unknown[]) => { calls.push({ op: 'order', args }); return Promise.resolve(selectResult); };
  b['single'] = () => nextWrite();
  b['maybeSingle'] = () => nextWrite();
  b['then'] = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => nextWrite().then(res, rej);
  return b;
}

const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
const client = {
  from: vi.fn(() => builder()),
  rpc: vi.fn((..._args: unknown[]) => Promise.resolve(rpcResult)),
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(() => Promise.resolve()),
};

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { useCategoryStoreSupabase, mapCategoryRow, toCategoryColumns, toMoveResult } from './useCategoriesSupabase';

const petsRow = {
  id: 'c1', name: 'Pets', normalized_name: 'pets', type: 'saida', color: '#111827',
  icon: '🐾', is_default: false, is_active: true,
};

beforeEach(() => {
  calls.length = 0;
  selectResult = { data: [], error: null };
  writeResult = { data: { id: 'new-id' }, error: null };
  writeQueue = [];
  rpcResult = { data: null, error: null };
  vi.clearAllMocks();
});

describe('mapCategoryRow / toCategoryColumns', () => {
  it('mapeia a linha validada pelo schema do app', () => {
    expect(mapCategoryRow(petsRow, 'u1')).toEqual({
      id: 'c1', uid: 'u1', name: 'Pets', normalizedName: 'pets', type: 'saida',
      color: '#111827', icon: '🐾', isDefault: false, isActive: true,
    });
  });

  it('linha inválida vira null e ícone vazio é omitido', () => {
    expect(mapCategoryRow({ ...petsRow, type: 'xyz' }, 'u1')).toBeNull();
    expect(mapCategoryRow({ ...petsRow, icon: null }, 'u1')).not.toHaveProperty('icon');
  });

  it('converte só os campos informados para colunas', () => {
    expect(toCategoryColumns({ name: 'Animais', normalizedName: 'animais', isActive: false }))
      .toEqual({ name: 'Animais', normalized_name: 'animais', is_active: false });
  });
});

describe('useCategoryStoreSupabase', () => {
  it('recarrega só a sessão avisada por outra aba sem aceitar dados do evento', async () => {
    const view = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(view.result.current.loading).toBe(false));
    selectResult = { data: [petsRow], error: null };
    const signal = (uid: string) => window.dispatchEvent(new StorageEvent('storage', {
      key: 'quantum:categories:' + uid, newValue: 'changed',
    }));
    calls.length = 0;
    act(() => { signal('u2'); });
    expect(calls).toHaveLength(0);
    act(() => { signal('u1'); });
    await waitFor(() => expect(view.result.current.userCategories.map(c => c.name)).toEqual(['Pets']));
    view.unmount();
  });

  it('categoria criada numa tela aparece nas outras abertas sem o tempo real', async () => {
    // Configurações e Movimentações usam instâncias separadas do hook. O canal de
    // tempo real do mock nunca entrega eventos: só o aviso local pode atualizar a outra.
    const settings = renderHook(() => useCategoryStoreSupabase('u1'));
    const movements = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(movements.result.current.loading).toBe(false));
    expect(movements.result.current.userCategories).toEqual([]);

    selectResult = { data: [petsRow], error: null };
    await act(async () => {
      await settings.result.current.insertCategory({
        name: 'Pets', normalizedName: 'pets', type: 'saida', color: '#111827', isDefault: false, isActive: true,
      });
    });

    await waitFor(() => expect(movements.result.current.userCategories.map(c => c.name)).toEqual(['Pets']));
    expect(settings.result.current.userCategories.map(c => c.name)).toEqual(['Pets']);
    settings.unmount();
    movements.unmount();
  });

  it('carrega categorias válidas e assina tempo real', async () => {
    selectResult = { data: [petsRow, { ...petsRow, id: 'bad', type: 'xyz' }], error: null };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.userCategories.map(c => c.id)).toEqual(['c1']);
    expect(client.channel).toHaveBeenCalledWith('categories:u1');
  });

  const pets = { name: 'Pets', normalizedName: 'pets', type: 'saida' as const, color: '#64748b', icon: '•', isDefault: false, isActive: true };
  const petsCols = { name: 'Pets', normalized_name: 'pets', type: 'saida', color: '#64748b', icon: '•', is_default: false, is_active: true };

  it('insertCategory insere sem user_id e devolve o id', async () => {
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let id: unknown = '';
    await act(async () => { id = await result.current.insertCategory(pets); });
    expect(id).toBe('new-id');
    expect(calls).toContainEqual({ op: 'insert', args: [petsCols] });
  });

  it('nome já existente e desativado: reativa a mesma linha', async () => {
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    writeQueue = [{ data: null, error: { code: '23505' } }, { data: [{ id: 'old' }], error: null }];
    let id: unknown = '';
    await act(async () => { id = await result.current.insertCategory(pets); });
    expect(id).toBe('old');
    expect(calls).toContainEqual({ op: 'update', args: [petsCols] });
    expect(calls).toContainEqual({ op: 'eq', args: ['is_active', false] });
  });

  it('nome já existente e ativo (outra aba): reaproveita sem sobrescrever', async () => {
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    writeQueue = [
      { data: null, error: { code: '23505' } },
      { data: [], error: null },
      { data: { id: 'ativa', name: 'Pets', normalized_name: 'pets', type: 'saida', color: '#123456', icon: null, is_default: false, is_active: true }, error: null },
    ];
    let stored: unknown;
    await act(async () => { stored = await result.current.insertCategory({ ...pets, name: 'pets' }); });
    // devolve a categoria gravada (nome canônico "Pets"), não o nome digitado agora
    expect(stored).toMatchObject({ id: 'ativa', name: 'Pets', type: 'saida' });
    expect(calls.filter(c => c.op === 'update')).toHaveLength(1); // só a tentativa restrita a is_active=false
  });

  it('falha ao carregar aparece em error', async () => {
    selectResult = { data: null, error: { code: '500' } };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.error).not.toBeNull());
  });

  it('patchCategory atualiza pelo id e traduz duplicata', async () => {
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await act(async () => { await result.current.patchCategory('c1', { isActive: false }); });
    expect(calls).toContainEqual({ op: 'update', args: [{ is_active: false }] });
    expect(calls).toContainEqual({ op: 'eq', args: ['id', 'c1'] });

    writeResult = { data: null, error: { code: '23505' } };
    await expect(result.current.patchCategory('c1', { name: 'X', normalizedName: 'x' }))
      .rejects.toThrow('Essa categoria já existe.');
  });

  it('erro ao criar vira mensagem amigável; sem usuário não grava', async () => {
    writeResult = { data: null, error: { code: '42501' } };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    const payload = { name: 'A', normalizedName: 'a', type: 'ambos' as const, color: '#000', isDefault: false, isActive: true };
    await expect(result.current.insertCategory(payload)).rejects.toThrow('Não foi possível criar a categoria.');

    vi.clearAllMocks();
    const { result: r0 } = renderHook(() => useCategoryStoreSupabase(''));
    await waitFor(() => expect(r0.current.loading).toBe(false));
    await expect(r0.current.insertCategory(payload)).rejects.toThrow(/autenticado/);
    expect(client.from).not.toHaveBeenCalled();
  });
});

describe('renomear e excluir no servidor', () => {
  it('toMoveResult lê as contagens e ignora valores estranhos', () => {
    expect(toMoveResult({ transactions: 3, recurring: 1, rules: 'x', budgets: -1 }))
      .toEqual({ transactions: 3, recurring: 1, rules: 0, challenges: 0, budgets: 0 });
    expect(toMoveResult(null).transactions).toBe(0);
  });

  it('renameCategoryEverywhere chama rename_category e devolve as contagens', async () => {
    rpcResult = { data: { transactions: 12, recurring: 0, rules: 1, challenges: 0, budgets: 2 }, error: null };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let moved: unknown;
    await act(async () => { moved = await result.current.renameCategoryEverywhere('c1', 'Academia', 'academia'); });
    expect(client.rpc).toHaveBeenCalledWith('rename_category', {
      p_id: 'c1', p_name: 'Academia', p_normalized_name: 'academia',
    });
    expect(moved).toMatchObject({ transactions: 12, rules: 1, budgets: 2 });
  });

  it('renomear para nome repetido vira mensagem clara', async () => {
    rpcResult = { data: null, error: { code: '23505' } };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    await expect(result.current.renameCategoryEverywhere('c1', 'Pets', 'pets'))
      .rejects.toThrow('Essa categoria já existe.');
  });

  it('deleteCategoryMovingTo chama delete_category com o destino', async () => {
    rpcResult = { data: { transactions: 4 }, error: null };
    const { result } = renderHook(() => useCategoryStoreSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    let moved: unknown;
    await act(async () => { moved = await result.current.deleteCategoryMovingTo('c1', 'Diversos'); });
    expect(client.rpc).toHaveBeenCalledWith('delete_category', { p_id: 'c1', p_move_to: 'Diversos' });
    expect(moved).toMatchObject({ transactions: 4 });

    rpcResult = { data: null, error: { code: '42501' } };
    await expect(result.current.deleteCategoryMovingTo('c1', 'Diversos'))
      .rejects.toThrow('Não foi possível excluir a categoria.');
  });
});
