// MOV02 — hipótese: inserção/remoção entre blocos, empate de data e resposta
// tardia fazem a lista paginada perder ou repetir lançamentos. Simulação com
// tabela em memória (mesma ordem e paginação por posição do PostgREST) e o
// gateway real. Critério: após estabilizar, IDs e soma iguais à referência.
// Dados fictícios.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type Row = { id: string; user_id: string; description: string; value_cents: number; type: string; category: string;
  date: string; created_at: string; deleted_at: string | null; [k: string]: unknown };

let table: Row[] = [];
/** Quando definido, segura a próxima resposta até ser liberada (resposta tardia). */
let gate: Promise<void> | null = null;
let realtime: (() => void) | null = null;

function query() {
  const filters: Array<(r: Row) => boolean> = [];
  const orders: Array<[string, boolean]> = [];
  let range: [number, number] = [0, 999];
  const b: Record<string, unknown> = {
    select: () => b,
    is: (col: string, v: null) => { filters.push(r => r[col] === v); return b; },
    gte: (col: string, v: string) => { filters.push(r => String(r[col]) >= v); return b; },
    lte: (col: string, v: string) => { filters.push(r => String(r[col]) <= v); return b; },
    eq: (col: string, v: string) => { filters.push(r => r[col] === v); return b; },
    order: (col: string, o: { ascending: boolean }) => { orders.push([col, o.ascending]); return b; },
    range: (from: number, to: number) => { range = [from, to]; return b; },
    then: (res: (v: unknown) => unknown) => {
      // Fotografa o estado no momento da consulta, como o banco faria.
      const rows = table.filter(r => filters.every(f => f(r))).sort((x, y) => {
        for (const [col, asc] of orders) {
          const c = String(x[col]).localeCompare(String(y[col]));
          if (c !== 0) return asc ? c : -c;
        }
        return 0;
      }).slice(range[0], range[1] + 1).map(r => ({ ...r }));
      const wait = gate ?? Promise.resolve();
      gate = null;
      return wait.then(() => res({ data: rows, error: null }));
    },
  };
  return b;
}

const channel = {
  on: (_e: string, _f: unknown, cb: () => void) => { realtime = cb; return channel; },
  subscribe: () => channel,
};
vi.mock('../../api/supabase/client', () => ({
  getSupabase: () => ({ from: () => query(), channel: () => channel, removeChannel: () => Promise.resolve() }),
}));
vi.mock('../../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { REALTIME_DEBOUNCE_MS, transactionGatewaySupabase as gw } from './transactionRepoSupabase';
import type { WindowPage } from '../../../hooks/transactionGateway';

const PAGE = 500;
const row = (i: number, over: Partial<Row> = {}): Row => ({
  id: `id-${String(i).padStart(5, '0')}`, user_id: 'u', description: `Fictício ${i}`, value_cents: 100 + i,
  type: 'saida', category: 'Outros', date: '2026-11-10', // mesma data para todos: empate desempatado por id
  created_at: `2026-11-10T00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}Z`,
  deleted_at: null, ...over,
});
const reference = () => table.filter(r => r.deleted_at === null);
/** As n primeiras linhas vivas na ordem da consulta (referência do que deve estar carregado). */
const top = (n: number, q: Record<string, string>) => {
  const col = q['dateFrom'] ? 'date' : 'created_at';
  return [...reference()].sort((a, b) => String(b[col]).localeCompare(String(a[col])) || b.id.localeCompare(a.id)).slice(0, n);
};
const ids = (rows: Array<{ id: string }>) => rows.map(r => r.id).sort();
const sum = (rows: Array<{ value_cents?: unknown }>) => rows.reduce((s, r) => s + Number(r.value_cents ?? 0), 0);

/** Junta janela + páginas antigas como o hook: janela que cobre o carregado substitui tudo. */
function client(q: Record<string, string>) {
  let window: WindowPage | null = null;
  let older: WindowPage['docs'] = [];
  const unsub = gw.subscribeWindow('u', q as never, page => {
    window = page;
    if (page.coversLoaded && page.rawCount >= PAGE) older = [];
  }, e => { throw e; });
  return {
    unsub,
    visible: () => {
      const seen = new Set<string>();
      return [...(window?.docs ?? []), ...older].filter(t => !seen.has(t.id) && seen.add(t.id));
    },
    loadOlder: async () => {
      const page = await gw.loadOlder('u', window!.cursor);
      older = [...older, ...page.docs];
    },
  };
}
const settle = async () => { await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS + 10); await vi.runOnlyPendingTimersAsync(); };

beforeEach(() => {
  vi.useFakeTimers();
  table = Array.from({ length: 1001 }, (_, i) => row(i));
  gate = null; realtime = null;
});
afterEach(() => { vi.useRealTimers(); });

describe.each([
  ['ordem padrão (created_at, id)', {}],
  ['período com empate de data (date, id)', { dateFrom: '2026-11-01', dateTo: '2026-11-30' }],
])('MOV02 — %s', (_label, q) => {
  it('inserção acima da fronteira entre carregar a janela e a página antiga', async () => {
    const c = client(q);
    await settle();
    table.push(row(5000, { created_at: '2026-12-31T00:00:00Z', value_cents: 10_001 }));
    await c.loadOlder();      // página antiga com deslocamento antigo: repete a linha da fronteira
    realtime!();
    await settle();
    const loaded = c.visible();
    const expected = top(1000, q as Record<string, string>); // 1.002 vivas; 2 páginas carregadas
    expect(new Set(loaded.map(t => t.id)).size).toBe(loaded.length); // sem repetidos
    expect(ids(loaded)).toEqual(ids(expected));
    expect(sum(loaded)).toBe(sum(expected));
    c.unsub();
  });

  it('remoção na primeira página antes da página antiga não perde a linha da fronteira', async () => {
    const c = client(q);
    await settle();
    table.find(r => r.id === 'id-01000')!.deleted_at = '2026-11-11T00:00:00Z';
    await c.loadOlder();
    realtime!();
    await settle();
    const ref = reference();
    const loaded = c.visible();
    // Tudo o que existe está visível (1.000 linhas cabem em 2 páginas) e nada removido aparece.
    expect(ids(loaded)).toEqual(ids(ref));
    expect(sum(loaded)).toBe(sum(ref));
    c.unsub();
  });

  it('resposta tardia de uma recarga antiga não sobrescreve a mais nova', async () => {
    const c = client(q);
    await settle();
    await c.loadOlder();
    let release!: () => void;
    gate = new Promise<void>(r => { release = r; });   // segura a próxima recarga (antiga)
    realtime!();
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS + 10);
    table.find(r => r.id === 'id-00900')!.deleted_at = '2026-11-11T00:00:00Z'; // está no 1º bloco da recarga antiga
    realtime!();                                       // recarga nova, já sem a linha removida
    await vi.advanceTimersByTimeAsync(REALTIME_DEBOUNCE_MS + 10);
    release();                                         // a antiga chega por último
    await settle();
    const ref = reference();
    const loaded = c.visible();
    expect(ids(loaded)).toEqual(ids(ref));
    expect(sum(loaded)).toBe(sum(ref));
    c.unsub();
  });
});
