import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * Nenhuma tela fica numa coluna estreita e centralizada (docs/QUANTUM-LAYOUT-DESKTOP.md).
 * A medida real, no navegador, está em e2e/tests/28-largura-das-telas.spec.ts.
 */
const SRC = join(__dirname, '..');
/** Janelas e desenhos ilustrativos, que não são a página. */
const ALLOWED = new Set(['components/CommandPalette.tsx', 'features/remuneracao/PayrollExample.tsx']);
const LARGE = /\bmax-w-(?:md|lg|xl|[2-7]xl|screen-\w+|\[\d+(?:px|rem)\])(?![\w-])/;

const files = (dir: string): string[] => readdirSync(dir, { withFileTypes: true }).flatMap(entry =>
  entry.isDirectory() ? files(join(dir, entry.name)) : /(?<!\.test)\.tsx$/.test(entry.name) ? [join(dir, entry.name)] : []);

/** Trechos com largura máxima e centralização na mesma lista de classes. */
const centeredColumns = (source: string) =>
  (source.match(/(["'`])(?:(?!\1)[^\n])*\1/g) ?? []).filter(text => /\bmx-auto\b/.test(text) && LARGE.test(text));

describe('largura das telas', () => {
  it('reconhece a coluna centralizada', () => {
    expect(centeredColumns('<div className="mx-auto max-w-3xl space-y-4">')).toHaveLength(1);
    expect(centeredColumns('<div className="max-w-[900px] mx-auto">')).toHaveLength(1);
    expect(centeredColumns('<p className="max-w-prose">')).toHaveLength(0);
  });

  it('nenhuma tela usa largura máxima com centralização', () => {
    const found = files(SRC).flatMap(file => {
      const name = relative(SRC, file).split('\\').join('/');
      return ALLOWED.has(name) ? [] : centeredColumns(readFileSync(file, 'utf8')).map(text => `${name}: ${text}`);
    });
    expect(found).toEqual([]);
  });
});
