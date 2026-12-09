import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, relative } from 'node:path';

/**
 * Guarda de layout do celular: botões flutuantes não podem ficar sobre a
 * barra inferior (MobileBottomNav, `fixed bottom-0 z-40`, ~56px + área segura).
 *
 * Achado de QA: o FAB "Nova transação" usava `fixed bottom-6 right-6 z-50` e
 * cobria o item "Mais" — no iPhone não dava para abrir o menu completo.
 *
 * Regra: elemento `fixed` visível no celular (sem `hidden` sem prefixo) com
 * `bottom-N` precisa de N ≥ 20 (5rem) ou de um `bottom-[calc(...)]`.
 */
const SRC = resolve(__dirname, '..');

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) {
      if (name === '__tests__' || name === 'node_modules') continue;
      walk(full, out);
    } else if (/\.tsx$/.test(name) && !/\.test\.tsx$/.test(name)) {
      out.push(full);
    }
  }
  return out;
}

const CLASS_RE = /className=(?:"([^"]*)"|\{`([^`]*)`\})/g;

describe('botões flutuantes no celular', () => {
  it('nenhum elemento fixo do celular fica na faixa da barra inferior', () => {
    const offenders: string[] = [];
    for (const file of walk(SRC)) {
      const text = readFileSync(file, 'utf8');
      for (const m of text.matchAll(CLASS_RE)) {
        const cls = (m[1] ?? m[2] ?? '').split(/\s+/);
        if (!cls.includes('fixed')) continue;
        // escondido no celular (aparece só em sm/md/lg)
        if (cls.includes('hidden')) continue;
        // a própria barra e camadas de tela cheia ficam de fora
        if (cls.includes('bottom-0') || cls.includes('inset-0') || cls.includes('inset-x-0')) continue;
        const bottom = cls.find((c) => /^bottom-/.test(c));
        if (!bottom) continue;
        if (bottom.startsWith('bottom-[calc(')) continue;
        const n = Number(/^bottom-(\d+(?:\.\d+)?)$/.exec(bottom)?.[1]);
        if (Number.isFinite(n) && n < 20) {
          offenders.push(`${relative(SRC, file)}: ${bottom}`);
        }
      }
    }
    expect(offenders).toEqual([]);
  });

  it('mantém o atalho flutuante de IA só no desktop, fora do menu aberto e sem o modo privacidade', () => {
    const app = readFileSync(resolve(SRC, 'App.tsx'), 'utf8');
    const launcher = app.match(/\{!isPrivacyMode && !isMobileMenuOpen && \(\s*<button\s[\s\S]*?data-testid="ai-chat-fab"\s+className="([^"]+)"/);
    expect(launcher).not.toBeNull();
    const classes = launcher?.[1]?.split(/\s+/) ?? [];
    expect(classes).toEqual(expect.arrayContaining(['fixed', 'hidden', 'lg:flex']));
    expect(classes.some(c => /^(?:sm|md):(?:block|flex|inline-flex|grid)$/.test(c))).toBe(false);
  });
});
