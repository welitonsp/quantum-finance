import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

type Row = Record<string, unknown>;
const calls: Array<{ op: string; args: unknown[] }> = [];
/** Linhas do banco de mentira. Cada gravação troca a versão, como o gatilho de `updated_at`. */
let table: Row[] = [];
let version = 0;
let writeError: unknown = null;
/** Roda entre a leitura e a gravação: é o outro aparelho chegando primeiro. */
let betweenReadAndWrite: (() => void) | null = null;

const stamp = () => `v${++version}`;
function otherDevice(change: (row: Row) => void) { change(table[0]!); table[0]!['updated_at'] = stamp(); }

function builder() {
  const b: Record<string, unknown> = {};
  const filters: Array<[string, unknown]> = [];
  let op = 'select';
  let payload: Row = {};
  const start = (name: string) => (arg?: unknown) => {
    calls.push({ op: name, args: [arg] });
    if (name !== 'select') { op = name; payload = arg as Row; }
    return b;
  };
  for (const name of ['select', 'insert', 'update', 'delete']) b[name] = start(name);
  b['eq'] = (column: string, value: unknown) => { calls.push({ op: 'eq', args: [column, value] }); filters.push([column, value]); return b; };
  const run = async (): Promise<{ data: Row[] | null; error: unknown }> => {
    if (op === 'select') {
      const found = structuredClone(table.filter((r) => filters.every(([c, v]) => r[c] === v)));
      betweenReadAndWrite?.();
      return { data: found, error: null };
    }
    if (writeError) return { data: null, error: writeError };
    if (op === 'insert') {
      if (table.some((r) => r['id'] === payload['id'])) return { data: null, error: { code: '23505' } };
      const now = stamp();
      table.push({ ...row(), ...payload, created_at: now, updated_at: now });
      return { data: null, error: null };
    }
    const matched = table.filter((r) => filters.every(([c, v]) => r[c] === v));
    if (op === 'delete') table = table.filter((r) => !matched.includes(r));
    else for (const r of matched) Object.assign(r, structuredClone(payload), { updated_at: stamp() });
    return { data: structuredClone(matched), error: null };
  };
  b['order'] = (...args: unknown[]) => { calls.push({ op: 'order', args }); return Promise.resolve({ data: structuredClone(table), error: null }); };
  b['maybeSingle'] = async () => { const { data, error } = await run(); return { data: data?.[0] ?? null, error }; };
  b['then'] = (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => run().then(res, rej);
  return b;
}

const channel = { on: vi.fn(() => channel), subscribe: vi.fn(() => channel) };
const client = {
  from: vi.fn(() => builder()),
  channel: vi.fn(() => channel),
  removeChannel: vi.fn(() => Promise.resolve()),
};

vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { useShoppingListsSupabase, mapShoppingListRow, type ShoppingListRow } from './useShoppingListsSupabase';
import type { Centavos } from '../../../shared/types/money';
import type { ShoppingListItem } from '../../../shared/types/shopping';

const ITEM: ShoppingListItem = {
  id: 'i1', productName: 'Arroz', quantity: '2', unit: 'un',
  estimatedUnitPriceCents: 1000 as Centavos, estimatedTotalCents: 2000 as Centavos,
  checked: false, createdAt: '2026-11-20T00:00:00Z',
};

function row(over: Partial<ShoppingListRow> = {}): ShoppingListRow & Row {
  return {
    id: 'l1', user_id: 'u1', name: 'Mercado', scheduled_date: null,
    estimated_total_cents: '2000', actual_total_cents: null, status: 'open',
    linked_transaction_id: null, items: [ITEM],
    created_at: '2026-11-20T00:00:00Z', updated_at: '2026-11-20T00:00:00Z', ...over,
  };
}

function lastUpdate(): Record<string, unknown> {
  const u = [...calls].reverse().find((c) => c.op === 'update');
  return u?.args[0] as Record<string, unknown>;
}

async function renderReady() {
  const hook = renderHook(() => useShoppingListsSupabase('u1'));
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}

beforeEach(() => {
  calls.length = 0;
  table = [row()];
  version = 0;
  writeError = null;
  betweenReadAndWrite = null;
  vi.clearAllMocks();
});

describe('mapShoppingListRow', () => {
  it('mapeia a linha em centavos e omite campos vazios', () => {
    expect(mapShoppingListRow(row())).toEqual({
      id: 'l1', uid: 'u1', name: 'Mercado', estimatedTotalCents: 2000, status: 'open',
      items: [ITEM], createdAt: '2026-11-20T00:00:00Z', updatedAt: '2026-11-20T00:00:00Z', schemaVersion: 1,
    });
  });

  it('inclui data, total real e transação vinculada quando existem', () => {
    const list = mapShoppingListRow(row({
      scheduled_date: '2026-11-25', actual_total_cents: 1890, linked_transaction_id: 'tx1',
    }));
    expect(list.scheduledDate).toBe('2026-11-25');
    expect(list.actualTotalCents).toBe(1890);
    expect(list.linkedTransactionId).toBe('tx1');
  });

  it('protege contra status desconhecido e itens que não são lista', () => {
    const list = mapShoppingListRow(row({ status: 'lixo', items: { a: 1 } }));
    expect(list.status).toBe('open');
    expect(list.items).toEqual([]);
  });
});

const BEANS: ShoppingListItem = { ...ITEM, id: 'i2', productName: 'Feijão', estimatedTotalCents: 850 as Centavos };
const checked = (r: Row) => (r['items'] as ShoppingListItem[]).map((it) => [it.id, it.checked]);
const pay = (cents: number) => ({ checked: true, actualTotalCents: cents as Centavos });

describe('useShoppingListsSupabase', () => {
  it('carrega as listas mais recentes primeiro', async () => {
    const { result } = await renderReady();
    await waitFor(() => expect(result.current.lists).toHaveLength(1));
    expect(calls.find((c) => c.op === 'order')?.args).toEqual(['created_at', { ascending: false }]);
  });

  const NEW_LIST = { id: 'nova', name: '  Feira  ', scheduledDate: '2026-11-25', items: [
    { productName: 'Arroz', quantity: '2', unit: 'un' as const, estimatedUnitPriceCents: 1000 as Centavos, estimatedTotalCents: 2000 as Centavos },
    { productName: 'Feijão', quantity: '1', unit: 'un' as const, estimatedUnitPriceCents: 850 as Centavos, estimatedTotalCents: 850 as Centavos },
  ] };

  it('cria a lista inteira numa gravação só, sem enviar user_id', async () => {
    const { result } = await renderReady();
    await act(async () => { await expect(result.current.createList(NEW_LIST)).resolves.toBe('nova'); });
    expect(calls.filter((c) => c.op === 'insert' || c.op === 'update')).toHaveLength(1);
    expect(calls.find((c) => c.op === 'insert')?.args[0]).toEqual({
      id: 'nova', name: 'Feira', scheduled_date: '2026-11-25', estimated_total_cents: 2850, actual_total_cents: null, status: 'open',
      items: [expect.objectContaining({ productName: 'Arroz', checked: false }), expect.objectContaining({ productName: 'Feijão' })],
    });
  });

  it('item inválido não deixa lista pela metade', async () => {
    const { result } = await renderReady();
    await expect(result.current.createList({ ...NEW_LIST, items: [NEW_LIST.items[0]!, { ...NEW_LIST.items[1]!, quantity: '0' }] })).rejects.toThrow();
    expect(table).toHaveLength(1);
  });

  it('repetir depois de uma resposta perdida não cria outra e vale o formulário atual', async () => {
    const { result } = await renderReady();
    await act(async () => { await result.current.createList(NEW_LIST); });
    await act(async () => { await result.current.createList({ ...NEW_LIST, name: 'Feira grande' }); });
    expect(table.map((r) => r['name'])).toEqual(['Mercado', 'Feira grande']);
  });

  it('a repetição não desfaz o que outro aparelho mudou na lista', async () => {
    const { result } = renderHook(() => useShoppingListsSupabase('u1'));
    await act(async () => { await result.current.createList(NEW_LIST); });
    // tirar um item por comprar deixa a lista como «open»
    const change = () => { table[1]!['items'] = (table[1]!['items'] as unknown[]).slice(1); table[1]!['updated_at'] = stamp(); };
    change();
    const kept = structuredClone(table[1]!['items']);
    await act(async () => { await result.current.createList(NEW_LIST); });
    expect(table[1]!['items']).toEqual(kept);
  });

  it('a mudança que chega entre a leitura e a repetição também fica', async () => {
    const { result } = renderHook(() => useShoppingListsSupabase('u1'));
    await act(async () => { await result.current.createList(NEW_LIST); });
    betweenReadAndWrite = () => { betweenReadAndWrite = null; table[1]!['items'] = []; table[1]!['updated_at'] = stamp(); };
    await act(async () => { await result.current.createList(NEW_LIST); });
    expect(table[1]!['items']).toEqual([]);
  });

  it('marcar o único item conclui a lista e grava o total real', async () => {
    const { result } = await renderReady();
    await act(async () => { await result.current.checkItem('l1', 'i1', { ...pay(1900), actualUnitPriceCents: 950 as Centavos }); });
    expect(table[0]).toMatchObject({ status: 'done', actual_total_cents: 1900 });
  });

  it('dois toques ao mesmo tempo: as duas marcações ficam', async () => {
    table = [row({ items: [ITEM, BEANS] })];
    const { result } = await renderReady();
    await act(async () => {
      await Promise.all([result.current.checkItem('l1', 'i1', pay(1900)), result.current.checkItem('l1', 'i2', pay(800))]);
    });
    expect(checked(table[0]!)).toEqual([['i1', true], ['i2', true]]);
    expect(table[0]).toMatchObject({ status: 'done', actual_total_cents: 2700 });
  });

  it('outro aparelho gravou entre a leitura e a gravação: o pedido é refeito sobre a lista nova', async () => {
    table = [row({ items: [ITEM, BEANS] })];
    const { result } = await renderReady();
    betweenReadAndWrite = () => {
      betweenReadAndWrite = null;
      otherDevice((r) => { r['items'] = [ITEM, { ...BEANS, checked: true, actualTotalCents: 800 as Centavos }]; });
    };
    await act(async () => { await result.current.checkItem('l1', 'i1', pay(1900)); });
    expect(table[0]).toMatchObject({ status: 'done', actual_total_cents: 2700 });
    expect(calls.filter((c) => c.op === 'update')).toHaveLength(2);
  });

  it('o mesmo item com outro preço pede conferência e mostra o que está gravado', async () => {
    const { result } = await renderReady();
    otherDevice((r) => { r['items'] = [{ ...ITEM, checked: true, actualTotalCents: 1900 as Centavos }]; });
    await act(async () => { await expect(result.current.checkItem('l1', 'i1', pay(2100))).rejects.toThrow(/já foi marcado com outro preço/); });
    expect((table[0]!['items'] as ShoppingListItem[])[0]?.actualTotalCents).toBe(1900);
    await waitFor(() => expect(result.current.lists[0]?.items[0]?.checked).toBe(true));
    // marcar de novo sem preço mantém o preço informado no outro aparelho
    await act(async () => { await result.current.checkItem('l1', 'i1', { checked: true }); });
    expect((table[0]!['items'] as ShoppingListItem[])[0]?.actualTotalCents).toBe(1900);
  });

  it('marcado sem preço em um aparelho aceita o preço do outro', async () => {
    const { result } = await renderReady();
    otherDevice((r) => { r['items'] = [{ ...ITEM, checked: true }]; });
    await act(async () => { await result.current.checkItem('l1', 'i1', pay(2100)); });
    expect(table[0]).toMatchObject({ actual_total_cents: 2100 });
  });

  it('não remove um item que acabou de ser comprado nem marca um que já saiu', async () => {
    const { result } = await renderReady();
    await waitFor(() => expect(result.current.lists).toHaveLength(1));
    otherDevice((r) => { r['items'] = [{ ...ITEM, checked: true }]; });
    await act(async () => { await expect(result.current.removeItem('l1', 'i1')).rejects.toThrow(/acabou de ser marcado/); });
    expect(table[0]!['items']).toHaveLength(1);
    // visto já marcado na tela, remover é uma decisão consciente
    await waitFor(() => expect(result.current.lists[0]?.items[0]?.checked).toBe(true));
    await act(async () => { await result.current.removeItem('l1', 'i1'); });
    expect(table[0]!['items']).toEqual([]);
    await act(async () => { await expect(result.current.checkItem('l1', 'i1', { checked: true })).rejects.toThrow(/já foi removido/); });
  });

  it('lista que não para de mudar: desiste com aviso, sem sobrescrever', async () => {
    const { result } = await renderReady();
    betweenReadAndWrite = () => otherDevice(() => undefined);
    await act(async () => { await expect(result.current.checkItem('l1', 'i1', pay(1900))).rejects.toThrow(/mudando em outro aparelho/); });
    expect(checked(table[0]!)).toEqual([['i1', false]]);
  });

  it('remove item e recalcula o total', async () => {
    const { result } = await renderReady();
    await act(async () => { await result.current.removeItem('l1', 'i1'); });
    expect(lastUpdate()).toEqual({ items: [], estimated_total_cents: 0, actual_total_cents: null, status: 'open' });
  });

  it('remover o item já pago refaz o total real e a situação', async () => {
    const paid = { ...ITEM, id: 'i2', checked: true, actualTotalCents: 2000 as Centavos };
    table = [row({ items: [ITEM, paid] })];
    const { result } = await renderReady();
    await waitFor(() => expect(result.current.lists).toHaveLength(1));
    await act(async () => { await result.current.removeItem('l1', 'i2'); });
    expect(lastUpdate()).toEqual({ items: [ITEM], estimated_total_cents: 2000, actual_total_cents: null, status: 'open' });
  });

  it('desmarcar reabre a lista concluída e apaga o preço pago', async () => {
    table = [row({ items: [{ ...ITEM, checked: true, actualTotalCents: 1900 as Centavos }], status: 'done' })];
    const { result } = await renderReady();
    await act(async () => { await result.current.checkItem('l1', 'i1', { checked: false }); });
    expect(lastUpdate()).toMatchObject({ items: [ITEM], actual_total_cents: null, status: 'open' });
  });

  it('marcar sem preço conclui a lista com total real desconhecido, não zero', async () => {
    const { result } = await renderReady();
    await act(async () => { await result.current.checkItem('l1', 'i1', { checked: true }); });
    expect(lastUpdate()).toMatchObject({ actual_total_cents: null, status: 'done' });
  });

  it('lista inexistente recusa a alteração', async () => {
    const { result } = await renderReady();
    await act(async () => { await expect(result.current.removeItem('lx', 'i1')).rejects.toThrow('Esta lista foi excluída.'); });
  });

  it('concluir confere os itens; vincular transação e excluir continuam iguais', async () => {
    const { result } = await renderReady();
    await act(async () => { await expect(result.current.finishList('l1')).rejects.toThrow('Ainda há item por comprar'); });
    table = [row({ items: [{ ...ITEM, checked: true }], status: 'in_progress' })];
    await act(async () => { await result.current.finishList('l1'); });
    expect(table[0]!['status']).toBe('done');
    await act(async () => { await result.current.linkTransaction('l1', 'tx9'); });
    expect(lastUpdate()).toEqual({ linked_transaction_id: 'tx9' });
    await act(async () => { await result.current.deleteList('l1'); });
    expect(table).toEqual([]);
  });

  it('erro do banco vira mensagem genérica', async () => {
    const { result } = await renderReady();
    writeError = { code: '42501' };
    await act(async () => {
      await expect(result.current.checkItem('l1', 'i1', { checked: true })).rejects.toThrow('Não foi possível atualizar a lista.');
      await expect(result.current.createList({ id: 'x', name: 'Feira', items: [] })).rejects.toThrow('Não foi possível criar a lista.');
    });
  });
});
