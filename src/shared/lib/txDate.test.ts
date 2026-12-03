import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { parseTxDate } from './txDate';

describe('parseTxDate', () => {
  // O erro só aparece fora de UTC: roda no fuso de São Paulo (UTC-3).
  const originalTz = process.env.TZ;
  beforeAll(() => { process.env.TZ = 'America/Sao_Paulo'; });
  afterAll(() => { process.env.TZ = originalTz; });

  it('confirma o fuso de teste: o parser padrão erra o dia', () => {
    expect(new Date('2026-12-01').getDate()).toBe(30);
  });

  it('YYYY-MM-DD fica no mesmo dia e mês no fuso local', () => {
    const d = parseTxDate('2026-12-01');
    expect(d.getFullYear()).toBe(2026);
    expect(d.getMonth()).toBe(11);
    expect(d.getDate()).toBe(1);
  });

  it('31/12 não vira ano seguinte nem anterior', () => {
    const d = parseTxDate('2026-12-31');
    expect([d.getFullYear(), d.getMonth(), d.getDate()]).toEqual([2026, 11, 31]);
  });

  it('timestamp ISO completo usa o parser padrão', () => {
    expect(parseTxDate('2026-12-01T15:00:00.000Z').getTime()).toBe(Date.parse('2026-12-01T15:00:00.000Z'));
  });

  it('vazio ou inválido devolve data inválida (NaN), como antes', () => {
    expect(Number.isNaN(parseTxDate(undefined).getTime())).toBe(true);
    expect(Number.isNaN(parseTxDate('abc').getTime())).toBe(true);
  });
});
