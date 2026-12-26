import { describe, expect, it } from 'vitest';
import resolveConfig from 'tailwindcss/resolveConfig';
import colors from 'tailwindcss/colors';
// @ts-expect-error o arquivo de configuração é JavaScript puro, sem tipos
import config from '../../tailwind.config.js';

/** Lê as variáveis que o plugin do Tailwind registra para cada tema. */
function baseVars(): Record<string, Record<string, string>> {
  const out: Record<string, Record<string, string>> = {};
  for (const p of config.plugins as unknown as { handler: (api: unknown) => void }[]) {
    p.handler({ addVariant: () => {}, addBase: (rules: typeof out) => Object.assign(out, rules) });
  }
  return out;
}
const luminance = (rgb: number[]) => {
  const [r, g, b] = rgb.map(v => { const c = v / 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: number[], b: number[]) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};
const parse = (v: string) => v.split(' ').map(n => parseInt(n, 10));
const hex = (h: string) => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));

describe('texto colorido legível', () => {
  const vars = baseVars();

  it('no tema claro passa de 4,5:1 sobre o papel e sobre selo com 10% da própria cor', () => {
    const paper = [246, 247, 243];
    for (const [name, value] of Object.entries(vars[':root']!)) {
      const hue = name.split('-')[4] as 'red';
      const tint = hex(colors[hue][500]).map((c, i) => c * 0.1 + paper[i]! * 0.9);
      expect(contrast(parse(value), paper), name).toBeGreaterThanOrEqual(4.5);
      expect(contrast(parse(value), tint), `${name} no selo`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('no tema escuro mantém a cor original', () => {
    expect(parse(vars['.dark']!['--q-text-red-400']!)).toEqual(hex(colors.red[400]));
  });

  it('só o texto muda: fundo e borda seguem a paleta padrão', () => {
    const theme = resolveConfig(config).theme as unknown as Record<string, { red: Record<number, string> }>;
    expect(theme['textColor']!.red[400]).toContain('--q-text-red-400');
    expect(theme['textColor']!.red[600]).toBe(colors.red[600]);
    expect(theme['backgroundColor']!.red[400]).toBe(colors.red[400]);
  });
});
