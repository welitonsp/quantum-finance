import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';

/**
 * Guarda das datas de lançamento.
 *
 * `new Date('2026-12-01')` é meia-noite UTC; no Brasil ainda é 30/11. Ler a
 * data de um lançamento assim joga o dia 1º no mês anterior (cabeçalho,
 * relatórios, anomalias, gráficos). Use `parseTxDate` de `shared/lib/txDate`.
 */
const SRC = resolve(__dirname, '..');
const RAW = /new Date\(\s*(?:String\()?\(?\s*[a-zA-Z_]+\??\.(?:date|createdAt)\b/;

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.(ts|tsx)$/.test(name) && !/\.test\.(ts|tsx)$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

describe('datas de lançamento', () => {
  it('nenhum arquivo lê tx.date/createdAt com new Date() direto', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      readFileSync(file, 'utf8').split('\n').forEach((line, i) => {
        if (RAW.test(line)) offenders.push(`${relative(SRC, file)}:${i + 1}: ${line.trim()}`);
      });
    }
    expect(offenders, 'use parseTxDate (src/shared/lib/txDate.ts)').toEqual([]);
  });

  it('o padrão pega as formas que já causaram o erro', () => {
    expect(RAW.test("const d = new Date(tx.date ?? '');")).toBe(true);
    expect(RAW.test('const d = new Date((tx.date ?? tx.createdAt) as string);')).toBe(true);
    expect(RAW.test('const d = new Date(String(t.date || t.createdAt));')).toBe(true);
    expect(RAW.test('const d = new Date(row.created_at);')).toBe(false);
  });
});
