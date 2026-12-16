import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ op: string; args: unknown[] }> = [];
let tableData: Record<string, Array<unknown[] | { error: unknown }>> = {};
let tableError: Record<string, unknown> = {};
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
let logResult: { data: unknown; error: unknown } = { data: [], error: null };

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => { calls.push({ op, args: [table, ...args] }); return b; };
  b['select'] = record('select');
  b['order'] = record('order');
  b['range'] = (...args: unknown[]) => {
    calls.push({ op: 'range', args: [table, ...args] });
    if (tableError[table]) return Promise.resolve({ data: null, error: tableError[table] });
    const pages = tableData[table] ?? [];
    const page = pages.shift() ?? [];
    // Uma página pode simular falha: { error } no lugar das linhas.
    if (!Array.isArray(page)) return Promise.resolve({ data: null, error: (page as { error: unknown }).error });
    return Promise.resolve({ data: page, error: null });
  };
  b['limit'] = (...args: unknown[]) => { calls.push({ op: 'limit', args: [table, ...args] }); return Promise.resolve(logResult); };
  return b;
}

let activeUid = 'u1';
const getSession = vi.fn(async () => ({ data: { session: { user: { id: activeUid }, access_token: 'fixture-token-' + activeUid } }, error: null }));
const getUser = vi.fn(async (token: string) => ({ data: { user: { id: token.replace('fixture-token-', '') } }, error: null }));
const signOut = vi.fn(() => Promise.resolve({ error: null }));
const client = {
  from: vi.fn((table: string) => builder(table)),
  rpc: vi.fn((...args: unknown[]) => { calls.push({ op: 'rpc', args }); return Promise.resolve(rpcResult); }),
  auth: { signOut, getSession, getUser },
};
const { mockLog, mockDownload, duringPrepare } = vi.hoisted(() => ({
  mockLog: vi.fn(),
  mockDownload: vi.fn<(...args: unknown[]) => void>(),
  duringPrepare: vi.fn<() => Promise<void>>(),
}));

const pinned = vi.fn((_token: string) => client);
vi.mock('../../api/supabase/client', () => ({ getSupabase: () => client, createSupabaseForAccessToken: (token: string) => pinned(token) }));

vi.mock('../../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: mockLog }));
vi.mock('../DataPrivacyService', () => ({
  prepareUserExport: async (...args: unknown[]) => {
    await duringPrepare();
    return () => mockDownload(...args);
  },
}));

import {
  exportAllUserDataSupabase, deleteUserAccountSupabase, logDataProcessingEventSupabase,
  getDataProcessingLogSupabase, sanitizeExportRow, EXPORTABLE_TABLES, ExportIncompleteError,
} from './dataPrivacySupabase';

beforeEach(() => {
  activeUid = 'u1';
  calls.length = 0;
  tableData = {};
  tableError = {};
  rpcResult = { data: null, error: null };
  logResult = { data: [], error: null };
  vi.clearAllMocks();
});

describe('sanitizeExportRow', () => {
  it('remove user_id e import_hash e mantém o resto', () => {
    expect(sanitizeExportRow({ id: 't1', user_id: 'u1', import_hash: 'h', value_cents: 100 }))
      .toEqual({ id: 't1', value_cents: 100 });
  });
});

describe('exportAllUserDataSupabase', () => {
  it('não baixa cópia se o titular mudar entre a primeira e a última leitura', async () => {
    client.from.mockImplementationOnce((table: string) => { activeUid = 'u2'; return builder(table); });
    await expect(exportAllUserDataSupabase('u1')).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(pinned).toHaveBeenCalledOnce();
    expect(pinned).toHaveBeenCalledWith('fixture-token-u1');
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('não entrega a cópia se o titular mudar durante a preparação do arquivo', async () => {
    duringPrepare.mockImplementationOnce(async () => { activeUid = 'u2'; });
    await expect(exportAllUserDataSupabase('u1')).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(duringPrepare).toHaveBeenCalledOnce();
    expect(mockDownload).not.toHaveBeenCalled();
  });

  it('lê todas as tabelas, pagina de 1000 em 1000 e não exporta o uid', async () => {
    const big = Array.from({ length: 1000 }, (_, i) => ({ id: `t${i}`, user_id: 'u1', import_hash: 'h' }));
    tableData = { transactions: [big, [{ id: 't1000', user_id: 'u1' }]] };
    await exportAllUserDataSupabase('u1');

    const [uid, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(uid).toBe('u1');
    expect(Object.keys(collections)).toEqual(EXPORTABLE_TABLES.map((t) => t.table));
    expect(collections['transactions']).toHaveLength(1001);
    expect(JSON.stringify(collections)).not.toContain('u1');
    expect(calls.filter((c) => c.op === 'range' && c.args[0] === 'transactions').map((c) => c.args.slice(1)))
      .toEqual([[0, 999], [1000, 1999]]);
  });

  it('exporta vínculos e snapshots com ordem composta determinística e sem user_id', async () => {
    const rows = Array.from({ length: 1000 }, (_, i) => ({
      origin_task_id: 'task1', occurrence_month: String(i), user_id: 'u1',
      origin_transaction_id: 'tx' + i, value_cents: 12345,
    }));
    tableData = { recurring_execution_links: [rows, [{ origin_task_id: 'task2', occurrence_month: '2026-12', user_id: 'u1', transaction_id: null, origin_transaction_id: 'deleted-tx', value_cents: 999 }]] };
    await exportAllUserDataSupabase('u1');
    const [, collections, unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(collections['recurring_execution_links']).toHaveLength(1001);
    expect(collections['recurring_execution_links']?.[1000]).toEqual({
      origin_task_id: 'task2', occurrence_month: '2026-12', transaction_id: null, origin_transaction_id: 'deleted-tx', value_cents: 999,
    });
    expect(calls.filter(c => c.op === 'order' && c.args[0] === 'recurring_execution_links').map(c => c.args[1]))
      .toEqual(['origin_task_id', 'occurrence_month', 'origin_task_id', 'occurrence_month']);
    expect(unavailable).toEqual([]);
  });

  it('sinaliza ledger ainda não implantado sem inventar registros', async () => {
    tableError = { recurring_execution_links: { code: 'PGRST205' } };
    await exportAllUserDataSupabase('u1');
    const [, collections, unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(collections['recurring_execution_links']).toEqual([]);
    expect(unavailable).toEqual(['recurring_execution_links']);
  });

  it('sinaliza tabela indisponível sem confundir com uma tabela vazia', async () => {
    tableError = { goals: { code: '42501' } };
    await exportAllUserDataSupabase('u1');
    const [, collections, unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(collections['goals']).toEqual([]);
    expect(collections['accounts']).toEqual([]);
    expect(unavailable).toEqual(['goals']);
    expect(mockLog).toHaveBeenCalledWith('data_export', { code: '42501' });
  });
});

describe('deleteUserAccountSupabase', () => {
  it('não dispara a exclusão quando a sessão muda ao terminar de preparar a cópia', async () => {
    mockDownload.mockImplementationOnce(() => { activeUid = 'u2'; });
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(client.rpc).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });

  it('não desconecta a nova sessão se o titular mudar enquanto a RPC responde', async () => {
    client.rpc.mockImplementationOnce(async (...args: unknown[]) => {
      calls.push({ op: 'rpc', args });
      activeUid = 'u2';
      return { data: null, error: null };
    });
    await deleteUserAccountSupabase('u1');
    expect(client.rpc).toHaveBeenCalledWith('delete_my_account');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('exporta, chama a RPC e não encerra a sessão global', async () => {
    await deleteUserAccountSupabase('u1');
    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.op === 'rpc')?.args).toEqual(['delete_my_account']);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('sem login recente (QF401) pede novo login', async () => {
    rpcResult = { data: null, error: { code: 'QF401' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('outro erro vira mensagem genérica com log', async () => {
    rpcResult = { data: null, error: { code: 'XX000' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('Não foi possível excluir a conta.');
    expect(mockLog).toHaveBeenCalledWith('data_delete_account', { code: 'XX000' });
  });
});

describe('D1 — grupos com valor em aberto', () => {
  it('QF409 do banco vira GROUP_OBLIGATIONS_OPEN e a sessão continua', async () => {
    rpcResult = { data: null, error: { code: 'QF409' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('GROUP_OBLIGATIONS_OPEN');
    expect(signOut).not.toHaveBeenCalled();
  });
});

describe('EX01 — exclusão nunca segue silenciosamente uma cópia incompleta', () => {
  const rpcCalls = () => calls.filter((c) => c.op === 'rpc');

  it('cópia completa: devolve lista vazia e a exclusão prossegue', async () => {
    tableData = { transactions: [[{ id: 't1', user_id: 'u1', value_cents: 10001 }]] };
    await expect(exportAllUserDataSupabase('u1')).resolves.toEqual({ unavailableCollections: [], sessionRejected: false });
    calls.length = 0;
    await deleteUserAccountSupabase('u1');
    expect(rpcCalls().map((c) => c.args[0])).toEqual(['delete_my_account']);
  });

  it('tabela ausente (PGRST205): não chama a RPC e informa exatamente a coleção', async () => {
    tableError = { recurring_execution_links: { code: 'PGRST205' } };
    const err = await deleteUserAccountSupabase('u1').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ExportIncompleteError);
    expect((err as ExportIncompleteError).message).toBe('EXPORT_INCOMPLETE');
    expect((err as ExportIncompleteError).unavailableCollections).toEqual(['recurring_execution_links']);
    expect(rpcCalls()).toEqual([]);
    expect(signOut).not.toHaveBeenCalled();
    // A cópia parcial continua sendo entregue, com a lacuna declarada.
    expect(mockDownload).toHaveBeenCalledTimes(1);
  });

  it('segunda página falhando: descarta a primeira página e bloqueia a exclusão', async () => {
    const page1 = Array.from({ length: 1000 }, (_, i) => ({ id: `t${i}`, user_id: 'u1' }));
    tableData = { transactions: [page1, { error: { code: 'XX000' } }] };
    const result = await exportAllUserDataSupabase('u1');
    const [, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(result.unavailableCollections).toEqual(['transactions']);
    expect(collections['transactions']).toEqual([]);

    tableData = { transactions: [page1, { error: { code: 'XX000' } }] };
    calls.length = 0;
    await expect(deleteUserAccountSupabase('u1')).rejects.toBeInstanceOf(ExportIncompleteError);
    expect(rpcCalls()).toEqual([]);
  });

  it('sessão vencida durante a cópia: pede novo login, sem RPC e sem opção de aceitar', async () => {
    tableError = Object.fromEntries(EXPORTABLE_TABLES.map(({ table }) => [table, { code: 'PGRST301' }]));
    await expect(
      deleteUserAccountSupabase('u1', { acceptMissingCollections: EXPORTABLE_TABLES.map((t) => t.table) }),
    ).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(rpcCalls()).toEqual([]);
  });

  it('aceite explícito cobre só as coleções revisadas', async () => {
    tableError = { recurring_execution_links: { code: 'PGRST205' } };
    await deleteUserAccountSupabase('u1', { acceptMissingCollections: ['recurring_execution_links'] });
    expect(rpcCalls().map((c) => c.args[0])).toEqual(['delete_my_account']);
  });

  it('nova falha fora do aceite volta a bloquear', async () => {
    tableError = { recurring_execution_links: { code: 'PGRST205' }, goals: { code: '42501' } };
    const err = await deleteUserAccountSupabase('u1', { acceptMissingCollections: ['recurring_execution_links'] })
      .catch((e: unknown) => e);
    expect((err as ExportIncompleteError).unavailableCollections).toEqual(['goals', 'recurring_execution_links']);
    expect(rpcCalls()).toEqual([]);
  });
});

describe('EX02 — credenciais fora da cópia comum', () => {
  const MARKER = 'TOKEN-PUSH-FICTICIO-0123456789-SINTETICO';

  it('token bruto de push não chega ao arquivo; a data de cadastro permanece', async () => {
    tableData = { push_tokens: [[{ user_id: 'u1', token: MARKER, created_at: '2026-12-01T10:00:00Z' }]] };
    await exportAllUserDataSupabase('u1');
    const [, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(collections['push_tokens']).toEqual([{ created_at: '2026-12-01T10:00:00Z' }]);
    expect(JSON.stringify(collections)).not.toContain(MARKER);
  });

  it('a omissão é por tabela: coluna "token" de outra tabela não é tocada', () => {
    expect(sanitizeExportRow({ id: 'r1', token: 'palavra' }, 'category_rules')).toEqual({ id: 'r1', token: 'palavra' });
    expect(sanitizeExportRow({ token: MARKER, created_at: 'x' }, 'push_tokens')).toEqual({ created_at: 'x' });
  });
});

describe('registro LGPD', () => {
  it('pedidos vão pela RPC; consentimento fica com o gatilho do banco', async () => {
    await logDataProcessingEventSupabase('u1', 'export_requested', 'x'.repeat(300));
    expect(calls.find((c) => c.op === 'rpc')?.args).toEqual(['log_data_processing_event', {
      p_event_type: 'export_requested', p_details: 'x'.repeat(200),
    }]);
    calls.length = 0;
    await logDataProcessingEventSupabase('u1', 'consent_granted');
    expect(calls.some((c) => c.op === 'rpc')).toBe(false);
  });

  it('lê os últimos registros com data em toDate()', async () => {
    logResult = { data: [{ id: 7, event_type: 'export_requested', details: null, created_at: '2026-11-21T10:00:00Z' }], error: null };
    const entries = await getDataProcessingLogSupabase('u1', 10);
    expect(entries[0]?.id).toBe('7');
    expect(entries[0]?.eventType).toBe('export_requested');
    expect(entries[0]?.createdAt?.toDate().toISOString()).toBe('2026-11-21T10:00:00.000Z');
    expect(calls.find((c) => c.op === 'limit')?.args).toEqual(['data_processing_log', 10]);
  });
});
