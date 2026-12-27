import { expect, it } from 'vitest';
import { readingStatus } from './readingStatus';

it('distingue leitura, falha com histórico, ausência e data inconsistente', () => {
  const checkedAt = '2026-12-21T11:00:00.000Z';
  const now = Date.parse(checkedAt);
  const row = { id: 'A', url: 'https://example.org', checkedAt, failed: false, lastSuccess: checkedAt };
  expect(readingStatus(undefined, now)).toBe('Sem registro publicado.');
  expect(readingStatus(row, now - 1)).toBe('Sem registro publicado.');
  expect(readingStatus(row, now)).toContain('08:00');
  expect(readingStatus(row, now + 9 * 86_400_000)).toContain('mais de 8 dias');
  expect(readingStatus({ ...row, lastSuccess: null }, now)).toBe('Data inconsistente.');
  const failed = { ...row, failed: true, lastSuccess: '2026-12-14T11:00:00.000Z' };
  expect(readingStatus(failed, now)).toMatch(/Falha.*Último sucesso em 14\/12/);
  expect(readingStatus({ ...failed, lastSuccess: null }, now)).toContain('Sem leitura anterior');
  expect(readingStatus({ ...failed, lastSuccess: 'inválida' }, now)).toBe('Data inconsistente.');
});
