import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { parseTxDate, todayLocalISO } from './txDate';

describe('parseTxDate', () => {
  // O erro só aparece fora de UTC: tenta rodar no fuso de São Paulo (UTC-3).
  // Com --pool=threads (coverage) o TZ não muda em runtime, então as
  // asserções abaixo não dependem do fuso efetivo.
  const originalTz = process.env.TZ;
  beforeAll(() => { process.env.TZ = 'America/Sao_Paulo'; });
  afterAll(() => { process.env.TZ = originalTz; });

  it('YYYY-MM-DD vira meio-dia local, não meia-noite UTC', () => {
    expect(parseTxDate('2026-12-01').getTime()).toBe(new Date(2026, 11, 1, 12).getTime());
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

describe('todayLocalISO', () => {
  it('usa o dia do aparelho, não o de UTC (gasto lançado às 22h fica no dia certo)', () => {
    // 3 de dezembro, 22h no horário local: em UTC-3 já seria dia 4.
    expect(todayLocalISO(new Date(2026, 11, 3, 22, 30))).toBe('2026-12-03');
  });

  it('completa mês e dia com zero', () => {
    expect(todayLocalISO(new Date(2026, 0, 5, 9))).toBe('2026-01-05');
  });
});
