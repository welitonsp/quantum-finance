import type { Page } from '@playwright/test';

export interface WidthReport {
  /** Largura útil da tela, sem as margens da página. */
  usable: number;
  /** Faixas em que sobra espaço vazio ao lado dos cartões. */
  gaps: { top: number; height: number; empty: number; near: string }[];
  /** Grades com coluna vazia à direita, mesmo dentro de um cartão. */
  emptyColumns: { empty: number; near: string }[];
  /** Conteúdo cortado ou que faz a página rolar para o lado. */
  overflow: number;
}

/**
 * Mede quanto da largura os cartões ocupam. Percorre a página de cima a baixo e, em cada
 * faixa que tem cartão, soma a largura que nenhum cartão cobre: mais de 8 px nas bordas da
 * página ou de 40 px entre dois cartões. Texto solto e botões fora de cartão não entram.
 */
export async function measureWidth(page: Page): Promise<WidthReport> {
  return page.getByRole('main').evaluate(main => {
    const style = getComputedStyle(main);
    const box = main.getBoundingClientRect();
    const left = box.left + parseFloat(style.paddingLeft);
    const right = box.left + main.clientLeft + main.clientWidth - parseFloat(style.paddingRight);
    const cards = [...main.querySelectorAll<HTMLElement>('*')].flatMap(el => {
      if (el.matches('button, a, input, select, textarea, svg *, [role="tablist"] *, [role="group"], span')) return [];
      const css = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      const painted = parseFloat(css.borderLeftWidth) > 0 || css.backgroundImage !== 'none' || !/^(transparent|rgba\(.*, 0\))$/.test(css.backgroundColor);
      const framed = painted && parseFloat(css.borderTopLeftRadius) >= 8 && !el.closest('[aria-hidden="true"]');
      const shown = css.visibility !== 'hidden' && css.position !== 'fixed' && r.width >= 120 && r.height >= 56;
      return framed && shown ? [{ el, l: Math.max(left, r.left), r: Math.min(right, r.right), t: r.top, b: r.bottom }] : [];
    });
    const edges = [...new Set(cards.flatMap(c => [Math.round(c.t), Math.round(c.b)]))].sort((a, b) => a - b);
    const gaps: { top: number; height: number; empty: number; near: string }[] = [];
    for (let i = 0; i + 1 < edges.length; i++) {
      const y = (edges[i]! + edges[i + 1]!) / 2;
      const row = cards.filter(c => c.t <= y && c.b >= y).sort((a, b) => a.l - b.l);
      if (row.length === 0) continue;
      let empty = 0;
      let at = left;
      for (const c of row) {
        if (c.l - at > (at === left ? 8 : 40)) empty += c.l - at;
        at = Math.max(at, c.r);
      }
      if (right - at > 8) empty += right - at;
      const height = edges[i + 1]! - edges[i]!;
      // Até 24 px de altura é só o vão entre dois cartões da coluna vizinha.
      if (empty === 0 || height <= 24) continue;
      const last = gaps.at(-1);
      if (last && last.top + last.height === edges[i]! && Math.abs(last.empty - empty) < 8) last.height += height;
      else gaps.push({ top: edges[i]!, height, empty: Math.round(empty), near: (row[0]!.el.textContent ?? '').trim().slice(0, 40) });
    }
    const emptyColumns = [...main.querySelectorAll<HTMLElement>('*')].flatMap(el => {
      const css = getComputedStyle(el);
      const items = [...el.children].map(child => child.getBoundingClientRect()).filter(r => r.width > 1 && r.height > 1);
      if (css.display !== 'grid' || items.length < 2 || css.gridTemplateColumns.split(' ').length < 2) return [];
      const empty = el.getBoundingClientRect().right - parseFloat(css.paddingRight) - Math.max(...items.map(r => r.right));
      return empty > 40 ? [{ empty: Math.round(empty), near: (el.textContent ?? '').trim().slice(0, 40) }] : [];
    });
    const top = box.top - main.scrollTop;
    return {
      usable: Math.round(right - left),
      gaps: gaps.map(g => ({ ...g, top: Math.round(g.top - top) })),
      emptyColumns,
      overflow: main.scrollWidth - main.clientWidth,
    };
  });
}
