import { beforeEach, describe, expect, it, vi } from 'vitest';

const { mockFrom, mockIs, mockGte, mockLte, mockOrder, mockLimit, mockLog } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockIs: vi.fn(),
  mockGte: vi.fn(),
  mockLte: vi.fn(),
  mockOrder: vi.fn(),
  mockLimit: vi.fn(),
  mockLog: vi.fn(),
}));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: mockLog }));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => ({ from: mockFrom }) }));

import { findImportCandidateTransactions } from './importCandidateSearch';

const VALID = { uid: 'u1', periodStart: '2026-01-01', periodEnd: '2026-01-31' };

beforeEach(() => {
  vi.clearAllMocks();
  const query = {
    select: vi.fn(() => query), is: mockIs, gte: mockGte, lte: mockLte, order: mockOrder, limit: mockLimit,
  };
  for (const step of [mockFrom, mockIs, mockGte, mockLte, mockOrder]) step.mockReturnValue(query);
  mockLimit.mockResolvedValue({ data: [], error: null });
});

describe('findImportCandidateTransactions — guardas de entrada', () => {
  it.each([
    ['uid vazio',            { ...VALID, uid: '' }],
    ['uid só whitespace',    { ...VALID, uid: '   ' }],
    ['periodStart não-ISO (2026-1-05)', { ...VALID, periodStart: '2026-1-05' }],
    ['periodStart não-ISO (aaaa-bb-cc)', { ...VALID, periodStart: 'aaaa-bb-cc' }],
    ['data ISO inválida no calendário (2026-02-30)', { ...VALID, periodStart: '2026-02-30' }],
    ['periodEnd inválido',   { ...VALID, periodEnd: '2026-13-01' }],
    ['periodStart > periodEnd', { ...VALID, periodStart: '2026-02-01', periodEnd: '2026-01-01' }],
  ])('%s → retorna [] sem consultar', async (_label, params) => {
    const result = await findImportCandidateTransactions(params);
    expect(result).toEqual([]);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe('findImportCandidateTransactions — resolveMaxCandidates (via limit)', () => {
  it.each([
    ['omitido → default 300',    undefined, 300],
    ['NaN → default 300',        Number.NaN, 300],
    ['Infinity → default 300',   Number.POSITIVE_INFINITY, 300],
    ['0 → default 300',          0, 300],
    ['negativo → default 300',   -5, 300],
    ['fracionário → Math.floor', 12.9, 12],
    ['dentro do teto',           400, 400],
    ['acima do teto → 500',      999, 500],
  ])('%s', async (_label, maxCandidates, expected) => {
    await findImportCandidateTransactions({ ...VALID, maxCandidates: maxCandidates as number });
    expect(mockLimit).toHaveBeenCalledWith(expected);
  });
});

describe('findImportCandidateTransactions — montagem da query', () => {
  it('lê só lançamentos ativos do período, em ordem de data', async () => {
    await findImportCandidateTransactions(VALID);

    expect(mockFrom).toHaveBeenCalledWith('transactions');
    expect(mockIs).toHaveBeenCalledWith('deleted_at', null);
    expect(mockGte).toHaveBeenCalledWith('date', '2026-01-01');
    expect(mockLte).toHaveBeenCalledWith('date', '2026-01-31');
    expect(mockOrder).toHaveBeenCalledWith('date', { ascending: true });
  });
});

describe('findImportCandidateTransactions — mapeamento', () => {
  it('converte a linha do banco em lançamento, com os centavos preservados', async () => {
    mockLimit.mockResolvedValue({
      data: [{ id: 'a', description: 'Ativa', category: 'Outros', value_cents: '12345', type: 'saida', date: '2026-01-10' }],
      error: null,
    });

    const result = await findImportCandidateTransactions(VALID);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({ id: 'a', description: 'Ativa', category: 'Outros', value_cents: 12345 });
  });
});

describe('findImportCandidateTransactions — erro', () => {
  it('erro do banco → retorna [] e loga sanitizado', async () => {
    const failure = { message: 'perm denied' };
    mockLimit.mockResolvedValue({ data: null, error: failure });

    expect(await findImportCandidateTransactions(VALID)).toEqual([]);
    expect(mockLog).toHaveBeenCalledWith('import_candidate_search', failure);
  });
});
