import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ShoppingCart } from 'lucide-react';
import {
  ModuleEmpty,
  ModuleGroupTitle,
  ModuleHeader,
  ModuleLoading,
  ModulePage,
  ModuleSection,
  SummaryTile,
  SummaryTiles,
} from '../ModuleLayout';

describe('Padrão de tela de Compras (ModuleLayout)', () => {
  it('cabeçalho mostra título, subtítulo e ações', () => {
    render(
      <ModuleHeader
        icon={ShoppingCart}
        title="Controle de Dívidas"
        subtitle="Acompanhe suas dívidas"
        actions={<button type="button">Adicionar</button>}
      />,
    );
    expect(screen.getByRole('heading', { level: 1, name: 'Controle de Dívidas' })).toBeTruthy();
    expect(screen.getByText('Acompanhe suas dívidas')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Adicionar' })).toBeTruthy();
  });

  it('blocos de resumo mostram rótulo, valor e dica', () => {
    render(
      <SummaryTiles testId="resumo">
        <SummaryTile label="Restante" value="R$ 10,00" hint="Soma" mono />
        <SummaryTile label="Ativas" value="2" tone="blue" wideOnMobile />
      </SummaryTiles>,
    );
    const resumo = screen.getByTestId('resumo');
    expect(resumo.className).toContain('grid-cols-2');
    expect(screen.getByText('R$ 10,00').className).toContain('font-mono');
    expect(screen.getByText('2').className).toContain('text-blue-400');
    expect(screen.getByText('Soma')).toBeTruthy();
  });

  it('seção tem título de nível 2 e descrição', () => {
    render(
      <ModuleSection title="Plano" description="Explicação" testId="secao">
        <p>conteúdo</p>
      </ModuleSection>,
    );
    expect(screen.getByRole('heading', { level: 2, name: 'Plano' })).toBeTruthy();
    expect(screen.getByText('Explicação')).toBeTruthy();
    expect(screen.getByTestId('secao').tagName).toBe('SECTION');
  });

  it('estado vazio, título de grupo e carregando', () => {
    render(
      <ModulePage width="wide">
        <ModuleGroupTitle>Quitadas</ModuleGroupTitle>
        <ModuleEmpty message="Nada aqui" hint="Cadastre algo" action={<button type="button">Criar</button>} />
        <ModuleLoading label="Carregando lista" />
      </ModulePage>,
    );
    expect(screen.getByRole('heading', { name: 'Quitadas' })).toBeTruthy();
    expect(screen.getByText('Nada aqui')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Criar' })).toBeTruthy();
    expect(screen.getByRole('status', { name: 'Carregando lista' })).toBeTruthy();
  });
});
