import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/**
 * Guarda das cores de tema com opacidade (ex.: `bg-quantum-card/95`).
 *
 * O Tailwind 3 só gera `bg-quantum-card/95` quando a cor aceita o canal alfa
 * (`rgb(var(--x) / <alpha-value>)`). Com `var(--q-card)` puro, a classe some
 * do CSS em silêncio e o elemento fica transparente: menu lateral e barra
 * inferior do celular, painel do chat e ~200 cartões ficavam sem fundo.
 */
const ROOT = resolve(__dirname, '../..');
const css = readFileSync(resolve(ROOT, 'src/index.css'), 'utf8');
const twConfig = readFileSync(resolve(ROOT, 'tailwind.config.js'), 'utf8');
const quantumBlock = /quantum:\s*\{([\s\S]*?)\n\s*\}/.exec(twConfig)?.[1] ?? '';
const colors: Record<string, string> = Object.fromEntries(
  [...quantumBlock.matchAll(/(\w+):\s*'([^']+)'/g)].map((m) => [m[1]!, m[2]!]),
);

function block(selector: string): string {
  const start = css.indexOf(`${selector} {`);
  expect(start, `bloco ${selector} ausente em index.css`).toBeGreaterThanOrEqual(0);
  return css.slice(start, css.indexOf('}', start));
}

describe('tokens de tema com opacidade', () => {
  const themed = Object.entries(colors).filter(([, v]) => v.includes('var('));

  it('toda cor de tema baseada em variável aceita o canal alfa', () => {
    expect(themed.length).toBeGreaterThan(0);
    for (const [name, value] of themed) {
      expect(value, `quantum.${name}`).toMatch(/^rgb\(var\(--q-[a-z-]+-rgb\) \/ <alpha-value>\)$/);
    }
  });

  it('cada variável -rgb existe nos temas claro e escuro, em canais "R G B"', () => {
    const light = block(':root');
    const dark = block('.dark');
    for (const [name, value] of themed) {
      const varName = /var\((--q-[a-z-]+-rgb)\)/.exec(value)![1]!;
      for (const [theme, body] of [['claro', light], ['escuro', dark]] as const) {
        const m = new RegExp(`${varName}:\\s*([^;]+);`).exec(body);
        expect(m, `quantum.${name}: ${varName} ausente no tema ${theme}`).not.toBeNull();
        expect(m![1]!.trim()).toMatch(/^\d{1,3} \d{1,3} \d{1,3}$/);
      }
    }
  });

  it('o canal -rgb bate com a cor hexadecimal do mesmo token', () => {
    for (const body of [block(':root'), block('.dark')]) {
      for (const [, base, hex] of body.matchAll(/(--q-[a-z-]+):\s*#([0-9A-Fa-f]{6});/g)) {
        const rgb = new RegExp(`${base}-rgb:\\s*([^;]+);`).exec(body);
        if (!rgb) continue;
        const expected = [0, 2, 4].map((i) => parseInt(hex!.slice(i, i + 2), 16)).join(' ');
        expect(rgb[1]!.trim(), base).toBe(expected);
      }
    }
  });
});
