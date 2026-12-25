import { describe, expect, it } from 'vitest';
import {
  generateTransactionImportHash,
  normalizeImportTransaction,
  transactionToLedgerInput,
} from './LedgerService';
import { toCentavos } from '../types/money';
import type { Transaction } from '../types/transaction';

const baseInput = {
  description: '  Supermercado   ABC  ',
  value_cents: toCentavos('1.234,56'),
  type: 'saida',
  category: 'Alimentação',
  date: '2026-04-01',
  source: 'csv',
  fitId: 'FIT-1',
} as const;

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
