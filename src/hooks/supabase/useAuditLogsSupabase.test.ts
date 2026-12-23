import { describe, it, expect, vi, beforeEach } from 'vitest';
import { renderHook, waitFor, act } from '@testing-library/react';

const calls: Array<{ op: string; args: unknown[] }> = [];
type Result = { data: unknown; error: unknown };
let pages: Array<Result | Promise<Result>> = [];

function builder() {
  const b: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => { calls.push({ op, args }); return b; };
  for (const op of ['select', 'eq', 'order', 'limit', 'or']) b[op] = record(op);
  b['abortSignal'] = (...args: unknown[]) => {
    calls.push({ op: 'abortSignal', args });
    return Promise.resolve(pages.shift() ?? { data: [], error: null });
  };
  return b;
}

const client = { from: vi.fn((table: string) => { calls.push({ op: 'from', args: [table] }); return builder(); }) };
const { mockLog } = vi.hoisted(() => ({ mockLog: vi.fn() }));

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => client }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: mockLog }));
vi.mock('../../shared/api/firebase/index', () => ({ db: {} }));

import { useAuditLogs } from '../useAuditLogs';
import {
  useAuditLogsSupabase, mapAuditTimelineRow, AUDIT_TIMELINE_PAGE_SIZE, type AuditTimelineRow,
} from './useAuditLogsSupabase';

function row(i: number, over: Partial<AuditTimelineRow> = {}): AuditTimelineRow {
  return {
    id: `tx-${i}`, entity: 'transactions', action: 'CREATE', origin: 'manual',
    label: `Compra ${i}`, created_at: '2026-11-21T10:00:00Z', ...over,
  };
}

const stamp = '2026-11-21T10:00:00.987654+00:00';
const page = (start: number, n: number) => ({
  data: Array.from({ length: n }, (_, k) => row(start - k, { created_at: stamp })),
  error: null,
});

function deferred() {
  let resolve!: (r: Result) => void;
  const promise = new Promise<Result>(r => { resolve = r; });
  return { promise, resolve };
}
const signals = () => calls.filter(c => c.op === 'abortSignal').map(c => c.args[0] as AbortSignal);
const cursors = () => calls.filter(c => c.op === 'or').map(c => c.args[0]);

function revisitTab() {
  const spy = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  act(() => { document.dispatchEvent(new Event('visibilitychange')); });
  spy.mockRestore();
}

beforeEach(() => {
  calls.length = 0;
  pages = [];
  vi.clearAllMocks();
});

describe('mapAuditTimelineRow', () => {
  it('monta título por entidade/ação e subtítulo com rótulo e origem', () => {
    expect(mapAuditTimelineRow(row(1, { origin: 'ai' }))).toEqual({
      id: 'tx-1', title: 'Transação: criação', subtitle: 'Compra 1 • pelo Agente',
      timestamp: Date.parse('2026-11-21T10:00:00Z'),
    });
  });

  it('mostra a exclusão por período com quantidade e datas', () => {
    expect(mapAuditTimelineRow(row(3, {
      id: 'purge-3', entity: 'transaction_purges', action: 'DELETE', label: '2 lançamentos, de 01/03/2026 a 31/03/2026',
    }))).toMatchObject({
      title: 'Lançamentos: exclusão definitiva por período',
      subtitle: '2 lançamentos, de 01/03/2026 a 31/03/2026',
    });
  });

  it('valores desconhecidos têm textos neutros', () => {
    const v = mapAuditTimelineRow(row(2, { entity: 'x', action: 'y', origin: 'manual', label: '  ', created_at: null }));
    expect(v).toMatchObject({ title: 'Registro: alteração', subtitle: 'Sem descrição', timestamp: 0 });
  });

  it('planejamento usa o nome da tabela', () => {
    expect(mapAuditTimelineRow(row(3, { entity: 'goals', action: 'DELETE', label: 'Viagem' })).title).toBe('Meta: exclusão');
  });
});

describe('useAuditLogsSupabase', () => {
  it('o módulo de entrada carrega na ordem do app', () => {
    expect(typeof useAuditLogs).toBe('function');
  });

  it('carrega a primeira página da view, mais recentes primeiro', async () => {
    pages = [page(0, 3)];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.logs).toHaveLength(3);
    expect(result.current.hasMoreLogs).toBe(false);
    expect(calls.find((c) => c.op === 'from')?.args).toEqual(['audit_timeline']);
    expect(calls.filter((c) => c.op === 'order').map((c) => c.args)).toEqual([
      ['created_at', { ascending: false }], ['id', { ascending: false }],
    ]);
    expect(calls.find(c => c.op === 'eq')?.args).toEqual(['user_id', 'u1']);
    expect(calls.find(c => c.op === 'limit')?.args).toEqual([AUDIT_TIMELINE_PAGE_SIZE + 1]);
    expect(cursors()).toEqual([]);
  });

  it('usa data com microssegundos e ID, sem pular o item extra com timestamp igual', async () => {
    pages = [page(199, 51), page(149, 2)];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.hasMoreLogs).toBe(true));
    expect(result.current.logs.slice(-1)[0]?.id).toBe('tx-150');
    await act(async () => { await result.current.loadMoreLogs(); });
    expect(cursors()).toEqual([`created_at.lt."${stamp}",and(created_at.eq."${stamp}",id.lt.tx-150)`]);
    expect(result.current.logs.slice(-3).map(l => l.id)).toEqual(['tx-150', 'tx-149', 'tx-148']);
    expect(result.current.hasMoreLogs).toBe(false);
  });

  it('não promete outra página quando há exatamente 50 registros', async () => {
    pages = [page(199, 50)];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.logs).toHaveLength(50);
    expect(result.current.hasMoreLogs).toBe(false);
    await act(async () => { await result.current.loadMoreLogs(); });
    expect(signals()).toHaveLength(1);
  });

  it('mantém a extensão aberta ao voltar à aba, em consultas limitadas', async () => {
    pages = [page(199, 51), page(149, 51), page(200, 51), page(150, 51)];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.hasMoreLogs).toBe(true));
    await act(async () => { await result.current.loadMoreLogs(); });
    revisitTab();
    await waitFor(() => expect(result.current.logs[0]?.id).toBe('tx-200'));
    expect(result.current.logs).toHaveLength(100);
    expect(result.current.logs.slice(-1)[0]?.id).toBe('tx-101');
    expect(calls.filter(c => c.op === 'limit').map(c => c.args)).toEqual([[51], [51], [51], [51]]);
  });

  it('cancela a página antiga ao atualizar e ignora até uma resposta que chega tarde', async () => {
    const stale = deferred();
    const fresh = deferred();
    pages = [page(199, 51), stale.promise, page(200, 51), fresh.promise];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.hasMoreLogs).toBe(true));
    act(() => { void result.current.loadMoreLogs(); void result.current.loadMoreLogs(); });
    expect(signals()).toHaveLength(2);
    revisitTab();
    expect(signals()[1]?.aborted).toBe(true);
    await waitFor(() => expect(result.current.logs[0]?.id).toBe('tx-200'));
    act(() => { void result.current.loadMoreLogs(); });
    await act(async () => { stale.resolve(page(149, 1)); });
    expect(result.current.isLoadingMore).toBe(true);
    expect(result.current.logs.some(l => l.id === 'tx-149')).toBe(false);
    await act(async () => { fresh.resolve(page(150, 1)); });
    expect(result.current.logs.slice(-1)[0]?.id).toBe('tx-150');
    expect(result.current.isLoadingMore).toBe(false);
  });

  it('não reaproveita resposta ou cursor após troca de conta e cancela ao desmontar', async () => {
    const oldAccount = deferred();
    const newAccount = deferred();
    pages = [oldAccount.promise, newAccount.promise];
    const { result, rerender, unmount } = renderHook(({ uid }) => useAuditLogsSupabase(uid), {
      initialProps: { uid: 'u1' },
    });
    rerender({ uid: 'u2' });
    expect(signals()[0]?.aborted).toBe(true);
    expect(calls.filter(c => c.op === 'eq').map(c => c.args)).toEqual([['user_id', 'u1'], ['user_id', 'u2']]);
    await act(async () => { oldAccount.resolve(page(199, 51)); });
    expect(result.current.logs).toEqual([]);
    expect(result.current.hasMoreLogs).toBe(false);
    expect(result.current.loading).toBe(true);
    unmount();
    expect(signals()[1]?.aborted).toBe(true);
    newAccount.resolve(page(399, 1));
  });

  it('mantém a página e permite repetir a mesma consulta após erro', async () => {
    pages = [page(199, 51), { data: null, error: { code: 'timeout' } }, page(149, 1)];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.hasMoreLogs).toBe(true));
    await act(async () => { await result.current.loadMoreLogs(); });
    expect(result.current).toMatchObject({ error: 'Não foi possível carregar mais histórico.', isLoadingMore: false, hasMoreLogs: true });
    expect(result.current.logs).toHaveLength(50);
    await act(async () => { await result.current.loadMoreLogs(); });
    expect(cursors()[1]).toBe(cursors()[0]);
    expect(result.current.error).toBeNull();
    expect(result.current.logs.slice(-1)[0]?.id).toBe('tx-149');
  });

  it('erro de leitura mostra mensagem e registra log sanitizado', async () => {
    pages = [{ data: null, error: { code: '42501' } }];
    const { result } = renderHook(() => useAuditLogsSupabase('u1'));
    await waitFor(() => expect(result.current.error).toBe('Não foi possível carregar o histórico.'));
    expect(mockLog).toHaveBeenCalledWith('audit_logs_load', { code: '42501' });
  });

  it('sem usuário não consulta o banco', async () => {
    const { result } = renderHook(() => useAuditLogsSupabase(''));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(client.from).not.toHaveBeenCalled();
  });
});
