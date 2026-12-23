import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  PRIVACY_SAFE_PAGES, PrivateMoneyWorkspace, privateMoneyWorkspaceTitle,
} from '../PrivateMoneyWorkspace';
import { PAGE_NAMES } from '../../shared/config/pageNames';

describe('PrivateMoneyWorkspace', () => {
  it.each([
    ['history', 'Movimentações'],
    ['accounts', 'Contas'],
    ['cards', 'Cartões'],
    ['reports', 'Relatórios'],
    // H0.1b: telas que não leem o modo privacidade e mostravam valores.
    ['recurring', 'Despesas Fixas'],
    ['debts', 'Dívidas'],
    ['ir', 'Imposto de Renda'],
    ['patrimonio', 'Patrimônio'],
    ['shopping', 'Compras'],
  ])('usa o título de %s no modo privacidade', (page, title) => {
    expect(privateMoneyWorkspaceTitle(page)).toBe(title);
    render(<PrivateMoneyWorkspace title={title} />);
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
  });

  it('preserva a tela inicial e as telas que tratam a privacidade', () => {
    for (const page of ['dashboard', 'copilot', 'remuneracao', 'remuneracao-anual', 'cofre']) {
      expect(privateMoneyWorkspaceTitle(page)).toBeUndefined();
    }
  });

  it('nega por padrão uma tela desconhecida', () => {
    expect(privateMoneyWorkspaceTitle('tela-nova')).toBe('Esta tela');
  });
});

describe('H0.1b · toda tela do App está classificada para o modo privacidade', () => {
  const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
  const pages = new Set<string>();
  for (const m of app.matchAll(/renderedPage === '([a-z-]+)'/g)) pages.add(m[1]!);
  for (const m of app.matchAll(/\[([^\]]+)\] as const\)\.some\(t => t === renderedPage\)/g)) {
    for (const id of m[1]!.matchAll(/'([a-z-]+)'/g)) pages.add(id[1]!);
  }

  it('encontra as telas renderizadas pelo App', () => {
    expect(pages.size).toBeGreaterThanOrEqual(20);
  });

  it('cada tela é liberada de propósito ou tem título próprio de dados ocultos', () => {
    const unclassified = [...pages].filter(p => !PRIVACY_SAFE_PAGES.has(p) && !(p in PAGE_NAMES));
    expect(unclassified).toEqual([]);
  });

  it('nenhuma tela é escolhida por currentPage dentro da área de páginas', () => {
    const start = app.indexOf('<Suspense fallback={<QuantumLoader />}>');
    const end = app.indexOf('</Suspense>', start);
    expect(start).toBeGreaterThan(0);
    expect(app.slice(start, end)).not.toMatch(/currentPage ===|t === currentPage/);
  });
});
