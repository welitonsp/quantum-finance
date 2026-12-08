import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PrivateMoneyWorkspace, privateMoneyWorkspaceTitle } from '../PrivateMoneyWorkspace';

describe('PrivateMoneyWorkspace', () => {
  it.each([
    ['history', 'Movimentações'],
    ['accounts', 'Contas'],
    ['cards', 'Cartões'],
    ['reports', 'Análises'],
  ])('usa o título de %s no modo privacidade', (page, title) => {
    expect(privateMoneyWorkspaceTitle(page)).toBe(title);
    render(<PrivateMoneyWorkspace title={title} />);
    expect(screen.getByRole('heading', { name: title })).toBeVisible();
    expect(screen.getByText(/Dados ocultos pelo modo privacidade/)).toBeVisible();
  });

  it('preserva a tela inicial', () => {
    expect(privateMoneyWorkspaceTitle('dashboard')).toBeUndefined();
  });
});
