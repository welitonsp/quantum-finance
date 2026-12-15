import { beforeEach, describe, expect, it, vi } from 'vitest';
import { renderHook, waitFor } from '@testing-library/react';

type Page = { data: unknown; error: unknown; count: number | null };
const ranges: Array<[number, number]> = [];
let pages: Page[] = [];

function builder() {
  const b: Record<string, unknown> = {};
  const self = () => b;
  b['select'] = self;
  b['eq'] = self;
  b['order'] = self;
  b['range'] = (from: number, to: number) => {
    ranges.push([from, to]);
    return Promise.resolve(pages[ranges.length - 1] ?? { data: [], error: null, count: 0 });
  };
  return b;
}

vi.mock('../../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => ({ from: () => builder() }) }));
vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));
vi.mock('../../../hooks/supabase/useSupabaseTable', () => ({ reloadWhenVisible: () => () => {} }));

vi.stubEnv('VITE_ENABLE_PRODUCT_ALIAS_MEMORY', 'true');
const { useProductAliasMemory } = await import('./useProductAliasMemory');

const alias = (n: number) => ({
  id: `a${n}`, scope: 'description', source_description: `ITEM ${n}`, description_key: `item ${n}`,
  issuer_cnpj: null, fiscal_code: null, family: 'Arroz', category: 'Mercearia', created_at: '2026-12-15T00:00:00Z',
});
const many = (start: number, size: number) => Array.from({ length: size }, (_, i) => alias(start + i));

beforeEach(() => { ranges.length = 0; pages = []; });

describe('useProductAliasMemory', () => {
  it('lê mais de 1000 classificações em blocos e fica pronta com todas', async () => {
    pages = [
      { data: many(0, 1000), error: null, count: 1500 },
      { data: many(1000, 500), error: null, count: 1500 },
    ];
    const { result } = renderHook(() => useProductAliasMemory('u1'));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.aliases).toHaveLength(1500);
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  });

  it('fica indisponível se a contagem muda entre blocos', async () => {
    pages = [
      { data: many(0, 1000), error: null, count: 1500 },
      { data: many(1000, 501), error: null, count: 1501 },
    ];
    const { result } = renderHook(() => useProductAliasMemory('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
    expect(result.current.aliases).toEqual([]);
  });

  it('fica indisponível se um bloco repete classificação já lida', async () => {
    pages = [
      { data: many(0, 1000), error: null, count: 1001 },
      { data: [alias(999)], error: null, count: 1001 },
    ];
    const { result } = renderHook(() => useProductAliasMemory('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
  });

  it('fica indisponível se o servidor devolve menos linhas que o contado', async () => {
    pages = [{ data: many(0, 10), error: null, count: 12 }];
    const { result } = renderHook(() => useProductAliasMemory('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.ready).toBe(false);
  });

  it('memória vazia fica pronta sem segunda leitura', async () => {
    pages = [{ data: [], error: null, count: 0 }];
    const { result } = renderHook(() => useProductAliasMemory('u1'));
    await waitFor(() => expect(result.current.ready).toBe(true));
    expect(result.current.aliases).toEqual([]);
    expect(ranges).toHaveLength(1);
  });
});
