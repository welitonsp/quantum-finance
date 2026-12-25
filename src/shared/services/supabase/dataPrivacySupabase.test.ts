import { describe, it, expect, vi, beforeEach } from 'vitest';

const calls: Array<{ op: string; args: unknown[] }> = [];
let tableData: Record<string, Array<unknown[] | { error: unknown }>> = {};
let tableError: Record<string, unknown> = {};
let rpcResult: { data: unknown; error: unknown } = { data: null, error: null };
const PAYROLL_VERSION = '00000000-0000-4000-8000-000000000001';
const FIXTURE_SOURCE = '00000000-0000-4000-8000-000000000002';
const FIXTURE_RECORD = '00000000-0000-4000-8000-000000000003';
const RUBRIC_COLUMNS = ['payroll_sources', 'payroll_monthly_records', 'payroll_rubric_entries'] as const;
const EMPTY_PAYROLL = { copy_version: null, payroll_sources: [], payroll_monthly_records: [], payroll_rubric_entries: [] };
let payrollResult: { data: unknown; error: unknown } = { data: EMPTY_PAYROLL, error: null };
let overridePage: ((page: Record<string, unknown>, table: string) => unknown) | undefined;
function payrollMock(rpcName: unknown, args: Record<string, unknown> = {}) {
  if (rpcName !== 'payroll_copy_manifest' && rpcName !== 'payroll_copy_page') return rpcResult;
  if (payrollResult.error) return payrollResult;
  const raw = (payrollResult.data ?? {}) as Record<string, unknown>;
  if (rpcName === 'payroll_copy_manifest') return { error: null, data: {
    copy_version: raw['copy_version'],
    counts: Object.fromEntries(RUBRIC_COLUMNS.map(key => [key, Array.isArray(raw[key]) ? raw[key].length : null])),
  } };
  const table = args['p_collection'] as string;
  const idColumn = table === 'payroll_rubric_entries' ? 'record_id' : 'id';
  const rows = raw[table] as Record<string, unknown>[];
  const start = args['p_after_id'] === null ? 0
    : rows.findIndex(row => row[idColumn] === args['p_after_id']
        && (idColumn === 'id' || row['line_no'] === args['p_after_line'])) + 1;
  const page = { copy_version: raw['copy_version'], rows: rows.slice(start, start + 500) };
  return { error: null, data: overridePage ? overridePage(page, table) : page };
}
let logResult: { data: unknown; error: unknown } = { data: [], error: null };

function builder(table: string) {
  const b: Record<string, unknown> = {};
  const record = (op: string) => (...args: unknown[]) => { calls.push({ op, args: [table, ...args] }); return b; };
  b['select'] = record('select');
  b['order'] = record('order');
  b['eq'] = record('eq');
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

// Pasta de comprovantes em memória.
const bucketFiles = new Map<string, Blob>();
let bucketError: { list?: unknown; download?: unknown; remove?: unknown; upload?: unknown } = {};
const bucket = {
  list: vi.fn(async (prefix: string, { limit, offset }: { limit: number; offset: number }) => bucketError.list
    ? { data: null, error: bucketError.list }
    : { error: null, data: [...bucketFiles.keys()].filter(k => k.startsWith(prefix + '/')).sort()
      .slice(offset, offset + limit).map(k => ({ name: k.slice(prefix.length + 1) })) }),
  download: vi.fn(async (path: string) => bucketError.download
    ? { data: null, error: bucketError.download } : { data: bucketFiles.get(path)!, error: null }),
  remove: vi.fn(async (paths: string[]) => {
    calls.push({ op: 'remove', args: paths });
    if (bucketError.remove) return { data: null, error: bucketError.remove };
    return { data: paths.filter(p => bucketFiles.delete(p)), error: null };
  }),
  upload: vi.fn(async (path: string, blob: Blob) => {
    if (bucketError.upload) return { data: null, error: bucketError.upload };
    bucketFiles.set(path, blob);
    return { data: { path }, error: null };
  }),
};

let activeUid = 'u1';
const getSession = vi.fn(async () => ({ data: { session: { user: { id: activeUid }, access_token: 'fixture-token-' + activeUid } }, error: null }));
const getUser = vi.fn(async (token: string) => ({ data: { user: { id: token.replace('fixture-token-', '') } }, error: null }));
const signOut = vi.fn(() => Promise.resolve({ error: null }));
const client = {
  from: vi.fn((table: string) => builder(table)),
  rpc: vi.fn((...args: unknown[]) => { calls.push({ op: 'rpc', args }); return Promise.resolve(payrollMock(args[0], args[1] as Record<string, unknown> | undefined)); }),
  auth: { signOut, getSession, getUser },
  storage: { from: () => bucket },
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
  bucketFiles.clear();
  bucketError = {};
  activeUid = 'u1';
  calls.length = 0;
  tableData = {};
  tableError = {};
  rpcResult = { data: null, error: null };
  logResult = { data: [], error: null };
  payrollResult = { data: EMPTY_PAYROLL, error: null };
  overridePage = undefined;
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

  it('solicita a cópia da folha sob a mesma identidade da operação', async () => {
    await exportAllUserDataSupabase('u1');
    expect(pinned).toHaveBeenCalledOnce();
    expect(pinned).toHaveBeenCalledWith('fixture-token-u1');
    expect(client.rpc).toHaveBeenCalledWith('payroll_copy_manifest', { p_expected_user_id: 'u1' });
  });

  it('lê todas as tabelas, pagina de 1000 em 1000 e não exporta o uid', async () => {
    const big = Array.from({ length: 1000 }, (_, i) => ({ id: `t${i}`, user_id: 'u1', import_hash: 'h' }));
    tableData = { transactions: [big, [{ id: 't1000', user_id: 'u1' }]] };
    await exportAllUserDataSupabase('u1');

    const [uid, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(uid).toBe('u1');
    expect(Object.keys(collections)).toEqual([...EXPORTABLE_TABLES.map((t) => t.table), 'payroll_sources', 'payroll_monthly_records', 'payroll_rubric_entries']);
    expect(collections['transactions']).toHaveLength(1001);
    expect(JSON.stringify(collections)).not.toContain('u1');
    expect(calls.filter((c) => c.op === 'range' && c.args[0] === 'transactions').map((c) => c.args.slice(1)))
      .toEqual([[0, 999], [1000, 1999]]);
  });

  it('leva o número de dependentes informado no Imposto de Renda, ano a ano', async () => {
    tableData = { ir_dependent_counts: [[{ user_id: 'u1', calendar_year: 2025, dependent_count: 1 }, { user_id: 'u1', calendar_year: 2026, dependent_count: 2 }]] };
    await exportAllUserDataSupabase('u1');
    const [, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(collections['ir_dependent_counts']).toEqual([{ calendar_year: 2025, dependent_count: 1 }, { calendar_year: 2026, dependent_count: 2 }]);
    expect(calls.filter(c => c.op === 'order' && c.args[0] === 'ir_dependent_counts').map(c => c.args[1])).toEqual(['calendar_year']);
  });

  it('dos grupos, pede só o que é do titular e nunca o identificador ou o e-mail de outros', async () => {
    await exportAllUserDataSupabase('u1');
    expect(calls.filter(c => c.op === 'eq').map(c => c.args)).toEqual([
      ['group_members', 'user_id', 'u1'], ['group_expenses', 'payer_id', 'u1'], ['group_expense_shares', 'user_id', 'u1'],
    ]);
    const selected = (table: string) => String(calls.find(c => c.op === 'select' && c.args[0] === table)?.args[1]);
    for (const table of ['groups', 'group_members', 'group_expenses', 'group_expense_shares']) {
      expect(selected(table)).not.toMatch(/\*|owner_id|payer_id|user_id/);
    }
    expect(EXPORTABLE_TABLES.map(t => t.table)).not.toContain('group_invites');
    expect(selected('transactions')).toBe('*');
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
    expect(client.rpc).not.toHaveBeenCalledWith('delete_my_account_with_payroll_copy', { p_expected_user_id: 'u1', p_copy_version: null });
    expect(signOut).not.toHaveBeenCalled();
  });

  it('não desconecta a nova sessão se o titular mudar enquanto a RPC responde', async () => {
    client.rpc.mockResolvedValueOnce(payrollMock('payroll_copy_manifest'));
    client.rpc.mockImplementationOnce(async (...args: unknown[]) => {
      calls.push({ op: 'rpc', args });
      activeUid = 'u2';
      return { data: null, error: null };
    });
    await deleteUserAccountSupabase('u1');
    expect(client.rpc).toHaveBeenCalledWith('delete_my_account_with_payroll_copy', { p_expected_user_id: 'u1', p_copy_version: null });
    expect(signOut).not.toHaveBeenCalled();
  });

  it('exporta, chama a RPC e não encerra a sessão global', async () => {
    await deleteUserAccountSupabase('u1');
    expect(mockDownload).toHaveBeenCalledTimes(1);
    expect(calls.find((c) => c.op === 'rpc' && c.args[0] === 'delete_my_account_with_payroll_copy')?.args).toEqual(['delete_my_account_with_payroll_copy', { p_expected_user_id: 'u1', p_copy_version: null }]);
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

describe('comprovantes na exclusão da conta', () => {
  const deleteCall = () => calls.findIndex(c => c.op === 'rpc' && c.args[0] === 'delete_my_account_with_payroll_copy');
  const fill = (n: number) => {
    for (let i = 0; i < n; i += 1) bucketFiles.set(`u1/r${String(i).padStart(3, '0')}.pdf`, new Blob(['x'], { type: 'application/pdf' }));
    bucketFiles.set('u2/outro.pdf', new Blob(['y']));
  };

  it('apaga todos os arquivos da conta antes dela e não toca nos de outra pessoa', async () => {
    fill(130);
    await deleteUserAccountSupabase('u1');
    expect([...bucketFiles.keys()]).toEqual(['u2/outro.pdf']);
    expect(calls.findIndex(c => c.op === 'remove')).toBeLessThan(deleteCall());
  });

  it('recoloca os arquivos quando o banco recusa a exclusão', async () => {
    fill(2);
    rpcResult = { data: null, error: { code: 'QF409' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('GROUP_OBLIGATIONS_OPEN');
    expect([...bucketFiles.keys()].sort()).toEqual(['u1/r000.pdf', 'u1/r001.pdf', 'u2/outro.pdf']);
  });

  it.each(['list', 'download', 'remove'] as const)('falha em %s: a conta não é excluída', async (step) => {
    fill(2);
    bucketError = { [step]: { message: 'x' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('RECEIPTS_NOT_DELETED');
    expect(deleteCall()).toBe(-1);
    expect(bucketFiles.size).toBe(3);
  });

  it('avisa quando os arquivos não puderam voltar', async () => {
    fill(1);
    rpcResult = { data: null, error: { code: 'QF409' } };
    bucketError = { upload: { message: 'x' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('RECEIPTS_NOT_RESTORED');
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
  const rpcCalls = () => calls.filter((c) => c.op === 'rpc' && c.args[0] !== 'payroll_copy_manifest');

  it('cópia completa: devolve lista vazia e a exclusão prossegue', async () => {
    tableData = { transactions: [[{ id: 't1', user_id: 'u1', value_cents: 10001 }]] };
    await expect(exportAllUserDataSupabase('u1')).resolves.toEqual({ unavailableCollections: [], sessionRejected: false });
    calls.length = 0;
    await deleteUserAccountSupabase('u1');
    expect(rpcCalls().map((c) => c.args[0])).toEqual(['delete_my_account_with_payroll_copy']);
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
    expect(rpcCalls().map((c) => c.args[0])).toEqual(['delete_my_account_with_payroll_copy']);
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

describe('portabilidade de remuneração', () => {
  it('inclui as três coleções sem titular ou assinatura da folha', async () => {
    payrollResult = { error: null, data: {
      copy_version: PAYROLL_VERSION,
      payroll_sources: [{ id: FIXTURE_SOURCE, user_id: 'private' }],
      payroll_monthly_records: [{ id: FIXTURE_RECORD, source_id: FIXTURE_SOURCE, normalized_sha256: 'private' }],
      payroll_rubric_entries: [{ record_id: FIXTURE_RECORD, line_no: 1, code: 'A-01' }],
    } };
    await exportAllUserDataSupabase('u1');
    const [, collections, unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(collections['payroll_monthly_records']).toEqual([{ id: FIXTURE_RECORD, source_id: FIXTURE_SOURCE }]);
    expect(collections['payroll_rubric_entries']).toHaveLength(1);
    expect(JSON.stringify(collections)).not.toContain('private');
    expect(unavailable).toEqual([]);
  });
  it('envia a mesma versão à RPC e não a inclui no arquivo', async () => {
    payrollResult = { error: null, data: { ...EMPTY_PAYROLL, copy_version: PAYROLL_VERSION, payroll_sources: [{ id: FIXTURE_SOURCE }] } };
    await deleteUserAccountSupabase('u1');
    expect(client.rpc).toHaveBeenLastCalledWith('delete_my_account_with_payroll_copy', {
      p_expected_user_id: 'u1', p_copy_version: PAYROLL_VERSION,
    });
    expect(JSON.stringify(mockDownload.mock.calls)).not.toContain(PAYROLL_VERSION);
  });

  it('a falta de RPC não é tratada como folha vazia', async () => {
    payrollResult = { data: null, error: { code: 'PGRST202' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('PAYROLL_COPY_UNAVAILABLE');
    expect(calls.filter(c => c.op === 'rpc').map(c => c.args[0])).toEqual(['payroll_copy_manifest']);
  });

  it('cópia desatualizada não dispara novo pedido de exclusão', async () => {
    rpcResult = { data: null, error: { code: 'QF412' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('PAYROLL_COPY_OUTDATED');
    expect(calls.filter(c => c.op === 'rpc').map(c => c.args[0])).toEqual([
      'payroll_copy_manifest', 'delete_my_account_with_payroll_copy',
    ]);
    expect(signOut).not.toHaveBeenCalled();
  });

  it('baixa as 16.001 rubricas sem repetir a transição entre páginas', async () => {
    const records = Array.from({ length: 17 }, (_, i) => ({
      id: '00000000-0000-4000-8000-' + (i + 100).toString().padStart(12, '0'),
      source_id: FIXTURE_SOURCE,
    }));
    const rubrics = records.flatMap(({id}, i) => Array.from({ length: i === 16 ? 1 : 1000 }, (_, j) => ({
      record_id: id, line_no: j + 1,
    })));
    payrollResult = { error: null, data: { copy_version: PAYROLL_VERSION,
      payroll_sources: [{ id: FIXTURE_SOURCE }], payroll_monthly_records: records, payroll_rubric_entries: rubrics } };
    await expect(exportAllUserDataSupabase('u1')).resolves.toEqual({ unavailableCollections: [], sessionRejected: false });
    const [, collections] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>];
    expect(collections['payroll_rubric_entries']).toEqual(rubrics);
    expect(calls.filter(c => c.args[0] === 'payroll_copy_page'
      && (c.args[1] as {p_collection:string}).p_collection === 'payroll_rubric_entries')).toHaveLength(33);
  });

  it.each(['truncated', 'duplicate', 'changed'])('invalida a folha inteira se uma página está %s', async problem => {
    const rubrics = Array.from({ length: 501 }, (_, i) => ({ record_id: FIXTURE_RECORD, line_no: i + 1 }));
    payrollResult = { error: null, data: { copy_version: PAYROLL_VERSION, payroll_sources: [{ id: FIXTURE_SOURCE }],
      payroll_monthly_records: [{ id: FIXTURE_RECORD }], payroll_rubric_entries: rubrics } };
    overridePage = (page, table) => {
      if (table !== 'payroll_rubric_entries' || (page['rows'] as unknown[]).length !== 1) return page;
      if (problem === 'truncated') return { ...page, rows: [] };
      if (problem === 'duplicate') return { ...page, rows: [rubrics[499]] };
      return { ...page, copy_version: '00000000-0000-4000-8000-000000000009' };
    };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('PAYROLL_COPY_UNAVAILABLE');
    const [, collections, unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(unavailable).toEqual(RUBRIC_COLUMNS);
    expect(collections['payroll_sources']).toEqual([]);
    expect(collections['payroll_rubric_entries']).toEqual([]);
    expect(calls.some(c => c.args[0] === 'delete_my_account_with_payroll_copy')).toBe(false);
  });

  it('não exclui a conta quando a cópia da folha está incompleta', async () => {
    payrollResult = { error: null, data: { payroll_monthly_records: [{ id: 'partial' }] } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('PAYROLL_COPY_UNAVAILABLE');
    expect(calls.some(call => call.op === 'rpc' && call.args[0] === 'delete_my_account_with_payroll_copy')).toBe(false);
    const [,collections,unavailable] = mockDownload.mock.calls[0] as unknown as [string, Record<string, unknown[]>, string[]];
    expect(collections['payroll_monthly_records']).toEqual([]);
    expect(unavailable).toEqual(['payroll_sources','payroll_monthly_records','payroll_rubric_entries']);
  });
  it('não aceita apagar sem cópia da folha, ainda que as coleções tenham sido aceitas', async () => {
    payrollResult = { error: null, data: {} };
    await expect(deleteUserAccountSupabase('u1', {
      acceptMissingCollections: ['payroll_sources', 'payroll_monthly_records', 'payroll_rubric_entries'],
    })).rejects.toThrow('PAYROLL_COPY_UNAVAILABLE');
    expect(signOut).not.toHaveBeenCalled();
  });

  it('pede novo login se a sessão expirar na consulta da folha', async () => {
    payrollResult = { data: null, error: { code: 'PGRST301' } };
    await expect(deleteUserAccountSupabase('u1')).rejects.toThrow('REQUIRES_RECENT_LOGIN');
    expect(calls.some(call => call.op === 'rpc' && call.args[0] === 'delete_my_account_with_payroll_copy')).toBe(false);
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
