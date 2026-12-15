// GE01 — o Gêmeo só estima com cobertura completa de dívidas e recorrências.
// Acima do teto de 1.000 linhas por resposta, a leitura precisa paginar para
// confirmar a contagem; sem isso a estimativa ficava pausada para sempre.
// Também distingue "zero" (confirmado) de "indisponível". Dados fictícios.
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; created_at: string };
let table: Row[] = [];
let failOnRange: number | null = null;
let growBetweenPages = false;
let deleteCollectedBetweenPages = false;
const ranges: Array<[number, number]> = [];

function builder() {
  let range: [number, number] | null = null;
  const orders: Array<[string, boolean]> = [];
  let limit: number | null = null;
  const b: Record<string, unknown> = {
    select: () => b,
    order: (col: string, o: { ascending: boolean }) => { orders.push([col, o.ascending]); return b; },
    limit: (n: number) => { limit = n; return b; },
    range: (from: number, to: number) => { range = [from, to]; ranges.push(range); return b; },
    then: (res: (v: unknown) => unknown) => {
      if (range && failOnRange === range[0]) return Promise.resolve({ data: null, error: { code: 'XX000' }, count: null }).then(res);
      if (range && range[0] > 0 && growBetweenPages) table = [...table, { id: 'novo', created_at: '2026-12-31' }];
      // Apaga uma linha já lida: a contagem nova coincide com o que foi coletado.
      if (range && range[0] > 0 && deleteCollectedBetweenPages) { table = table.slice(1); deleteCollectedBetweenPages = false; }
      const sorted = [...table].sort((x, y) => {
        for (const [col, asc] of orders) {
          const c = String(x[col as keyof Row]).localeCompare(String(y[col as keyof Row]));
          if (c !== 0) return asc ? c : -c;
        }
        return 0;
      });
      const [from, to] = range ?? [0, (limit ?? 1000) - 1];
      // O servidor nunca devolve mais de 1.000 linhas por resposta.
      const data = sorted.slice(from, Math.min(to + 1, from + 1000));
      return Promise.resolve({ data, error: null, count: table.length }).then(res);
    },
  };
  return b;
}

const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
vi.mock('../../shared/api/supabase/client', () => ({
  getSupabase: () => ({ from: () => builder(), channel: () => channel, removeChannel: () => Promise.resolve() }),
}));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { SERVER_MAX_ROWS, useSupabaseTable } from './useSupabaseTable';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r-${String(i).padStart(5, '0')}`, created_at: '2026-12-01' }));
const opts = { table: 'debts', columns: '*', orderBy: 'created_at', verifyFullCount: true, map: (r: Row) => r, loadOp: 'debt_load' as never };

beforeEach(() => { table = []; failOnRange = null; growBetweenPages = false; deleteCollectedBetweenPages = false; ranges.length = 0; });

describe('GE01 — cobertura completa para o Gêmeo', () => {
  it('1.001 registros: pagina, confirma a contagem e libera as estimativas', async () => {
    table = rows(SERVER_MAX_ROWS + 1);
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(result.current.readyForEstimates).toBe(true));
    expect(result.current.items).toHaveLength(1001);
    expect(new Set(result.current.items.map(r => r.id)).size).toBe(1001);
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
  });

  it('exatamente 1.000 registros: uma leitura só, pronto', async () => {
    table = rows(1000);
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(result.current.readyForEstimates).toBe(true));
    expect(ranges).toEqual([]);
  });

  it('zero registros é zero confirmado (pronto), não indisponível', async () => {
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.readyForEstimates).toBe(true);
    expect(result.current.items).toEqual([]);
    expect(result.current.error).toBeNull();
  });

  it('falha na segunda página: indisponível, sem estimar com metade', async () => {
    table = rows(1001);
    failOnRange = 1000;
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(result.current.error).not.toBeNull());
    expect(result.current.readyForEstimates).toBe(false);
  });

  it('linha nova entre as páginas: contagem diverge e não confirma', async () => {
    table = rows(1001);
    growBetweenPages = true;
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(ranges.length).toBeGreaterThanOrEqual(2));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.readyForEstimates).toBe(false);
  });

  it('linha já lida apagada entre as páginas: contagem igual ao coletado não confirma', async () => {
    table = rows(1001);
    deleteCollectedBetweenPages = true;
    const { result } = renderHook(() => useSupabaseTable('u-ficticio', opts));
    await waitFor(() => expect(ranges.length).toBeGreaterThanOrEqual(1));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.readyForEstimates).toBe(false);
  });
});
