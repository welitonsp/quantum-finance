// Bens no Supabase: colunas gravadas, leitura confirmada e erro sem detalhes. Dados fictícios.
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const calls: Array<{ op: string; args: unknown[] }> = [];
let selectResult: { data: unknown; error: unknown; count: number | null };
let writeError: unknown;

function builder() {
  const b: Record<string, unknown> = {};
  for (const op of ['select', 'insert', 'update', 'delete', 'eq']) {
    b[op] = (...args: unknown[]) => { calls.push({ op, args }); return b; };
  }
  b['order'] = () => Promise.resolve(selectResult);
  b['then'] = (res: (v: unknown) => unknown) => Promise.resolve({ error: writeError }).then(res);
  return b;
}
const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
vi.mock('../../shared/api/supabase/client', () => ({
  getSupabase: () => ({ from: () => builder(), channel: () => channel, removeChannel: () => Promise.resolve() }),
}));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import type { Centavos } from '../../shared/types/money';
import { sumAssetsCents } from '../useAssets';
import { mapAssetRow, useAssetsSupabase } from './useAssetsSupabase';

const row = { id: 'h', name: 'Casa fictícia', kind: 'imovel', value_cents: '20000000', valued_on: '2026-01-10' };
const input = { name: 'Casa fictícia', kind: 'imovel' as const, valueCents: 20_000_000 as Centavos, valuedOn: '2026-01-10' };

beforeEach(() => {
  calls.length = 0;
  selectResult = { data: [row], error: null, count: 1 };
  writeError = null;
});

describe('bens no Supabase', () => {
  it('lê em centavos inteiros e trata tipo desconhecido como outro', () => {
    expect(mapAssetRow(row)).toEqual({ id: 'h', ...input });
    expect(mapAssetRow({ ...row, kind: 'barco' }).kind).toBe('outro');
    expect(sumAssetsCents([mapAssetRow(row), { valueCents: 50 as Centavos }])).toBe(20_000_050);
  });

  it('confirma a lista, inclui, altera e exclui', async () => {
    const { result } = renderHook(() => useAssetsSupabase('u1'));
    expect(result.current.status).toBe('loading');
    await waitFor(() => expect(result.current.status).toBe('ready'));
    const columns = { name: 'Casa fictícia', kind: 'imovel', value_cents: 20_000_000, valued_on: '2026-01-10' };
    await act(() => result.current.addAsset(input));
    expect(calls).toContainEqual({ op: 'insert', args: [columns] });
    await act(() => result.current.updateAsset('h', input));
    expect(calls).toContainEqual({ op: 'update', args: [columns] });
    await act(() => result.current.removeAsset('h'));
    expect(calls.filter(c => c.op === 'eq')).toEqual([{ op: 'eq', args: ['id', 'h'] }, { op: 'eq', args: ['id', 'h'] }]);
  });

  it('falha de leitura não vira lista vazia, e falha ao gravar é avisada', async () => {
    selectResult = { data: null, error: { message: 'x' }, count: null };
    writeError = { message: 'segredo' };
    const { result } = renderHook(() => useAssetsSupabase('u1'));
    await waitFor(() => expect(result.current.status).toBe('unavailable'));
    await expect(result.current.addAsset(input)).rejects.toThrow('Não foi possível salvar o bem.');
    await expect(result.current.updateAsset('h', input)).rejects.toThrow('Não foi possível salvar o bem.');
    await expect(result.current.removeAsset('h')).rejects.toThrow('Não foi possível excluir o bem.');
  });
});
