import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LedgerService,
  generateTransactionImportHash,
  normalizeImportTransaction,
  transactionToLedgerInput,
} from './LedgerService';
import { toCentavos } from '../types/money';
import type { Transaction } from '../types/transaction';

const {
  mockCollection,
  mockDoc,
  mockRunTransaction,
  mockServerTimestamp,
  mockTransactionGet,
  mockTransactionSet,
} = vi.hoisted(() => {
  const mockCollection = vi.fn((_db: unknown, ...segments: string[]) => ({ path: segments.join('/') }));
  const mockDoc = vi.fn((_dbOrCollection: { path?: string } | unknown, ...segments: string[]) => {
    const base = typeof _dbOrCollection === 'object' && _dbOrCollection && 'path' in _dbOrCollection
      ? String((_dbOrCollection as { path?: string }).path)
      : '';
    return { path: [base, ...segments].filter(Boolean).join('/') };
  });
  const mockServerTimestamp = vi.fn().mockReturnValue({ _serverTimestamp: true });
  const mockTransactionGet = vi.fn().mockResolvedValue({ exists: () => false });
  const mockTransactionSet = vi.fn();
  const mockRunTransaction = vi.fn(async (_db: unknown, callback: (tx: unknown) => unknown) => callback({
    get: mockTransactionGet,
    set: mockTransactionSet,
  }));

  return {
    mockCollection,
    mockDoc,
    mockRunTransaction,
    mockServerTimestamp,
    mockTransactionGet,
    mockTransactionSet,
  };
});

vi.mock('firebase/firestore', () => ({
  collection: mockCollection,
  doc: mockDoc,
  runTransaction: mockRunTransaction,
  serverTimestamp: mockServerTimestamp,
}));

vi.mock('../api/firebase/index', () => ({ db: { _isMock: true }, functions: { _isMock: true } }));

const baseInput = {
  description: '  Supermercado   ABC  ',
  value_cents: toCentavos('1.234,56'),
  type: 'saida',
  category: 'Alimentação',
  date: '2026-04-01',
  source: 'csv',
  fitId: 'FIT-1',
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  mockTransactionGet.mockResolvedValue({ exists: () => false });
});

describe('LedgerService.normalizeImportTransaction', () => {
  it('normaliza dados importados para contrato v2 em centavos', () => {
    const normalized = normalizeImportTransaction(baseInput);

    expect(normalized).toEqual(expect.objectContaining({
      description: 'Supermercado ABC',
      value_cents: 123456,
      type: 'saida',
      category: baseInput.category,
      source: 'csv',
      schemaVersion: 2,
      fitId: 'FIT-1',
    }));
  });

  it('preserva categoria personalizada válida na importação', () => {
    const normalized = normalizeImportTransaction({ ...baseInput, category: 'Petshop' });

    expect(normalized).toEqual(expect.objectContaining({
      category: 'Petshop',
      value_cents: 123456,
      schemaVersion: 2,
    }));
  });

  it('rejeita valor zero e data inválida', () => {
    expect(normalizeImportTransaction({ ...baseInput, value_cents: 0 })).toBeNull();
    expect(normalizeImportTransaction({ ...baseInput, date: '01/04/2026' })).toBeNull();
  });
});

describe('LedgerService hash de importação', () => {
  it('gera hash determinístico com descrição normalizada', async () => {
    const tx1 = normalizeImportTransaction(baseInput);
    const tx2 = normalizeImportTransaction({
      ...baseInput,
      description: 'SUPERMERCADO ABC',
    });

    expect(tx1).not.toBeNull();
    expect(tx2).not.toBeNull();
    if (!tx1 || !tx2) return;

    const h1 = await generateTransactionImportHash('uid1', tx1);
    const h2 = await generateTransactionImportHash('uid1', tx2);

    expect(h1).toBe(h2);
    expect(h1).toMatch(/^[a-f0-9]{64}$/);
  });

  it('só muda a chave de ocorrências adicionais quando não há FITID', async () => {
    const tx = normalizeImportTransaction({ ...baseInput, fitId: null })!;
    const legacy = await generateTransactionImportHash('uid1', tx);
    const second = await generateTransactionImportHash('uid1', tx, 2);
    expect(second).not.toBe(legacy);
    await expect(generateTransactionImportHash('uid1', tx, 1)).resolves.toBe(legacy);
    await expect(generateTransactionImportHash('uid1', tx, 2)).resolves.toBe(second);
    await expect(generateTransactionImportHash('uid1', tx, 3)).resolves.not.toBe(second);
    const withId = { ...tx, fitId: 'id-externo' };
    await expect(generateTransactionImportHash('uid1', withId, 2))
      .resolves.toBe(await generateTransactionImportHash('uid1', withId));
  });

  it('altera hash quando fitId muda', async () => {
    const tx1 = normalizeImportTransaction(baseInput);
    const tx2 = normalizeImportTransaction({ ...baseInput, fitId: 'FIT-2' });

    expect(tx1).not.toBeNull();
    expect(tx2).not.toBeNull();
    if (!tx1 || !tx2) return;

    await expect(generateTransactionImportHash('uid1', tx1))
      .resolves.not.toBe(await generateTransactionImportHash('uid1', tx2));
  });
});

describe('LedgerService.importTransactions', () => {
  it('não descarta transação importada com categoria personalizada válida', async () => {
    const result = await LedgerService.importTransactions('uid1', [
      { ...baseInput, category: 'Academia' },
    ]);

    expect(result).toEqual({ added: 1, duplicates: 0, invalid: 0 });
    const transactionPayload = mockTransactionSet.mock.calls[0]?.[1] as Record<string, unknown>;
    const historyRef = mockTransactionSet.mock.calls[1]?.[0] as { path?: string };
    const historyPayload = mockTransactionSet.mock.calls[1]?.[1] as Record<string, unknown>;
    const auditPayload = mockTransactionSet.mock.calls[2]?.[1] as Record<string, unknown>;

    expect(transactionPayload).toEqual(expect.objectContaining({
      category: 'Academia',
      value_cents: 123456,
      importHash: expect.any(String),
    }));
    expect(transactionPayload).not.toHaveProperty('correlationId');
    expect(String(historyRef.path)).toContain(`transactions/${String(transactionPayload.importHash)}/history/create`);
    expect(historyPayload).toEqual(expect.objectContaining({
      action: 'CREATE',
      origin: 'import',
      txId: transactionPayload.importHash,
      correlationId: expect.stringMatching(/^bulk_[A-Za-z0-9_-]{11,75}$/),
      amount_cents: 123456,
      category: 'Academia',
      schemaVersion: 1,
      after: expect.objectContaining({
        description: 'Supermercado ABC',
        category: 'Academia',
        value_cents: 123456,
        source: 'csv',
      }),
    }));
    expect(historyPayload).not.toHaveProperty('before');
    expect(historyPayload).not.toHaveProperty('importHash');
    for (const forbidden of ['id', 'uid', 'value', 'importHash', '_lastOpId', 'correlationId']) {
      expect(historyPayload.after as Record<string, unknown>).not.toHaveProperty(forbidden);
    }
    expect(auditPayload).toEqual(expect.objectContaining({
      action: 'IMPORT_TRANSACTION',
      entity: 'TRANSACTION',
      txId: transactionPayload.importHash,
      source: 'csv',
      amount_cents: 123456,
      amount_display: 1234.56,
      schemaVersion: 2,
    }));
    expect(auditPayload).not.toHaveProperty('importHash');
  });

  it('importação duplicada no mesmo lote não cria duplicidade', async () => {
    const result = await LedgerService.importTransactions('uid1', [baseInput, { ...baseInput }]);

    expect(result).toEqual({ added: 1, duplicates: 1, invalid: 0 });
    expect(mockRunTransaction).toHaveBeenCalledTimes(1);
    expect(mockTransactionSet).toHaveBeenCalledTimes(3);
    expect(mockTransactionSet.mock.calls[0]?.[1]).toEqual(expect.objectContaining({
      value_cents: 123456,
      importHash: expect.any(String),
      createdAt: { _serverTimestamp: true },
    }));
  });

  it('ocorrência confirmada cria outro documento em Firebase sem persistir o índice', async () => {
    const tx = { ...baseInput, fitId: null };
    const extra = { ...tx, _importOccurrence: 2 };
    await expect(LedgerService.importTransactions('uid1', [tx, extra]))
      .resolves.toEqual({ added: 2, duplicates: 0, invalid: 0 });
    const first = mockTransactionSet.mock.calls[0]?.[1] as Record<string, unknown>;
    const second = mockTransactionSet.mock.calls[3]?.[1] as Record<string, unknown>;
    expect(first['importHash']).not.toBe(second['importHash']);
    expect(second).not.toHaveProperty('_importOccurrence');
    mockTransactionGet.mockResolvedValue({ exists: () => true });
    await expect(LedgerService.importTransactions('uid1', [tx, extra]))
      .resolves.toEqual({ added: 0, duplicates: 2, invalid: 0 });
    expect(mockTransactionSet).toHaveBeenCalledTimes(6);
  });

  it('compartilha correlationId de lote entre histories da mesma importação', async () => {
    const result = await LedgerService.importTransactions('uid1', [
      baseInput,
      { ...baseInput, fitId: 'FIT-2' },
    ]);

    expect(result).toEqual({ added: 2, duplicates: 0, invalid: 0 });
    expect(mockTransactionSet).toHaveBeenCalledTimes(6);

    const firstHistory = mockTransactionSet.mock.calls[1]?.[1] as Record<string, unknown>;
    const secondHistory = mockTransactionSet.mock.calls[4]?.[1] as Record<string, unknown>;

    expect(firstHistory['correlationId']).toMatch(/^bulk_[A-Za-z0-9_-]{11,75}$/);
    expect(secondHistory['correlationId']).toBe(firstHistory['correlationId']);
    expect(firstHistory['after']).not.toHaveProperty('importHash');
    expect(secondHistory['after']).not.toHaveProperty('importHash');
  });

  it('duplicata existente no Firestore preserva createdAt original', async () => {
    mockTransactionGet.mockResolvedValue({ exists: () => true });

    const result = await LedgerService.importTransactions('uid1', [baseInput]);

    expect(result).toEqual({ added: 0, duplicates: 1, invalid: 0 });
    expect(mockTransactionSet).not.toHaveBeenCalled();
  });

  it('contabiliza entradas inválidas no contador invalid (linha 162-163)', async () => {
    const invalidInput = { description: 'X', value_cents: toCentavos(10), date: 'not-a-date', source: 'csv' as const };
    const result = await LedgerService.importTransactions('uid1', [invalidInput, baseInput]);

    // invalidInput falha na validação de data → invalid=1, baseInput válido → added=1
    expect(result.invalid).toBe(1);
    expect(result.added).toBe(1);
  });

  it('retorna cedo com zeros quando uid está vazio', async () => {
    const result = await LedgerService.importTransactions('', [baseInput]);
    expect(result).toEqual({ added: 0, duplicates: 0, invalid: 0 });
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });

  it('retorna cedo com zeros quando lista de entradas está vazia', async () => {
    const result = await LedgerService.importTransactions('uid1', []);
    expect(result).toEqual({ added: 0, duplicates: 0, invalid: 0 });
    expect(mockRunTransaction).not.toHaveBeenCalled();
  });
});

// ─── Suite: normalizeImportTransaction — branches adicionais ──────────────────

describe('LedgerService.normalizeImportTransaction — branches não cobertos', () => {
  it('retorna null quando description é muito curta (< 2 chars)', () => {
    expect(normalizeImportTransaction({ ...baseInput, description: 'A' })).toBeNull();
    expect(normalizeImportTransaction({ ...baseInput, description: '' })).toBeNull();
  });

  it('retorna null quando value_cents e value são ambos ausentes', () => {
    const { value_cents, ...withoutValue } = baseInput;
    void value_cents;
    expect(normalizeImportTransaction(withoutValue)).toBeNull();
  });

  it('aceita value como fallback quando value_cents ausente', () => {
    const { value_cents, ...withoutCents } = baseInput;
    void value_cents;
    const result = normalizeImportTransaction({ ...withoutCents, value: '1.234,56' });
    expect(result).not.toBeNull();
    expect(result!.value_cents).toBe(123456);
  });

  it('inclui account, accountId, cardId quando fornecidos', () => {
    const result = normalizeImportTransaction({
      ...baseInput,
      account: 'Conta Corrente',
      accountId: 'acc-1',
      cardId: 'card-1',
    });
    expect(result).not.toBeNull();
    expect(result!.account).toBe('Conta Corrente');
    expect(result!.accountId).toBe('acc-1');
    expect(result!.cardId).toBe('card-1');
  });
});

// ─── Suite: transactionToLedgerInput ─────────────────────────────────────────

describe('transactionToLedgerInput', () => {

  it('extrai todos os campos presentes de uma transaction completa', () => {
    const tx: Partial<Transaction> = {
      description: 'Supermercado',
      value_cents: toCentavos(10),
      type: 'saida',
      category: 'Alimentação',
      date: '2026-01-01',
      source: 'csv',
      fitId: 'FIT-1',
      account: 'Conta Principal',
      accountId: 'acc-1',
      cardId: 'card-1',
      tags: ['casa'],
      isRecurring: true,
    };
    const input = transactionToLedgerInput(tx);
    expect(input.description).toBe('Supermercado');
    expect(input.value_cents).toBe(toCentavos(10));
    expect(input.type).toBe('saida');
    expect(input.category).toBe('Alimentação');
    expect(input.date).toBe('2026-01-01');
    expect(input.source).toBe('csv');
    expect(input.fitId).toBe('FIT-1');
    expect(input.account).toBe('Conta Principal');
    expect(input.accountId).toBe('acc-1');
    expect(input.cardId).toBe('card-1');
    expect(input.tags).toEqual(['casa']);
    expect(input.isRecurring).toBe(true);
  });

  it('exclui source inválido (não inclui no input)', () => {
    const tx: Partial<Transaction> = {
      description: 'Test',
      value_cents: toCentavos(5),
      source: 'bank-api' as never,
    };
    const input = transactionToLedgerInput(tx);
    expect(input).not.toHaveProperty('source');
  });

  it('inclui todos os source válidos', () => {
    for (const source of ['csv', 'ofx', 'pdf', 'manual'] as const) {
      const input = transactionToLedgerInput({ source });
      expect(input.source).toBe(source);
    }
  });

  it('retorna objeto vazio para transaction sem campos', () => {
    const input = transactionToLedgerInput({});
    expect(Object.keys(input)).toHaveLength(0);
  });

  it('inclui value legado quando presente (para compatibilidade)', () => {
    const tx: Partial<Transaction> = { value: 12.34 };
    const input = transactionToLedgerInput(tx);
    expect(input.value).toBe(12.34);
  });
});
