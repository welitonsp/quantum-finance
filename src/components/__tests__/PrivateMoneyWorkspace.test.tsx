import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrivateMoneyWorkspace, privateMoneyWorkspaceTitle } from '../PrivateMoneyWorkspace';
import { PAGE_NAMES } from '../../shared/config/pageNames';

describe('H0.1c · telas com os valores escondidos', () => {
  it('fecha só a tela de texto livre da IA', () => {
    const closed = Object.keys(PAGE_NAMES).filter(page => privateMoneyWorkspaceTitle(page) !== undefined);
    expect(closed).toEqual(['quantum']);
    render(<PrivateMoneyWorkspace title={privateMoneyWorkspaceTitle('quantum')!} />);
    expect(screen.getByRole('heading', { name: PAGE_NAMES.quantum })).toBeVisible();
    expect(screen.getByText(/Indisponível com os valores escondidos/)).toBeVisible();
  });

  it('nenhuma tela é escolhida por currentPage dentro da área de páginas', () => {
    const app = readFileSync(resolve(process.cwd(), 'src/App.tsx'), 'utf8');
    const start = app.indexOf('<Suspense fallback={<QuantumLoader />}>');
    const end = app.indexOf('</Suspense>', start);
    expect(start).toBeGreaterThan(0);
    expect(app.slice(start, end)).not.toMatch(/currentPage ===|t === currentPage/);
  });
});
