import { describe, expect, it } from 'vitest';
import { mapTransactionHistoryDoc } from './useTransactionHistory';

describe('mapTransactionHistoryDoc', () => {
  function mkDoc(data: Record<string, unknown>) {
    return { id: 'hist-1', data: () => data };
  }

  it('campos opcionais reason, correlationId, importHash presentes', () => {
    const event = mapTransactionHistoryDoc(mkDoc({
      action: 'UPDATE',
      txId: 'tx-1',
      reason: 'correção manual',
      correlationId: 'op_safe123456789012',
      importHash: 'a'.repeat(64),
      createdAt: { toMillis: () => 5000 },
      schemaVersion: 1,
    }));
    expect(event.reason).toBe('correção manual');
    expect(event.correlationId).toBe('op_safe123456789012');
    expect(event.importHash).toBe('a'.repeat(64));
  });

  it('campos opcionais ausentes não são adicionados ao evento', () => {
    const event = mapTransactionHistoryDoc(mkDoc({
      action: 'CREATE',
      txId: 'tx-2',
      createdAt: { toMillis: () => 1000 },
    }));
    expect(event).not.toHaveProperty('reason');
    expect(event).not.toHaveProperty('correlationId');
    expect(event).not.toHaveProperty('importHash');
    expect(event).not.toHaveProperty('before');
    expect(event).not.toHaveProperty('after');
    expect(event).not.toHaveProperty('changedFields');
  });

  it('action ausente usa DEFAULT_ACTION (UPDATE)', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ txId: 'tx-3', createdAt: 0 }));
    expect(event.action).toBe('UPDATE');
  });

  it('safeTimestamp com Date object', () => {
    const date = new Date('2026-01-01T00:00:00Z');
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'CREATE', txId: 'tx-4', createdAt: date }));
    expect(event.timestamp).toBe(date.getTime());
  });

  it('safeTimestamp com number', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'CREATE', txId: 'tx-5', createdAt: 9999 }));
    expect(event.timestamp).toBe(9999);
  });

  it('safeTimestamp com string ISO', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'CREATE', txId: 'tx-6', createdAt: '2026-01-01T00:00:00Z' }));
    expect(event.timestamp).toBeGreaterThan(0);
  });

  it('safeTimestamp com valor inválido retorna 0', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'CREATE', txId: 'tx-7', createdAt: null }));
    expect(event.timestamp).toBe(0);
  });

  it('before/after com array não são mapeados como record', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'UPDATE', txId: 'tx-8', before: [1, 2], after: null }));
    expect(event).not.toHaveProperty('before');
    expect(event).not.toHaveProperty('after');
  });

  it('changedFields com array misto filtra apenas strings', () => {
    const event = mapTransactionHistoryDoc(mkDoc({
      action: 'UPDATE', txId: 'tx-9',
      changedFields: ['category', 42, null, 'value_cents'],
    }));
    expect(event.changedFields).toEqual(['category', 'value_cents']);
  });

  it('changedFields com array vazio ou só não-strings não é adicionado', () => {
    const event = mapTransactionHistoryDoc(mkDoc({ action: 'UPDATE', txId: 'tx-10', changedFields: [42, null] }));
    expect(event).not.toHaveProperty('changedFields');
  });
});
