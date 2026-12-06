import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Card } from '../Card';
import { Button } from '../Button';
import { Badge } from '../Badge';
import { MetricCard } from '../MetricCard';
import { FinancialCard } from '../FinancialCard';
import { ChartCard } from '../ChartCard';

describe('Redesign P2 — regressão de componentes', () => {
  it('ativa o card por Enter e Espaço sem repetir a ação', () => {
    const action = vi.fn();
    render(<Card onClick={action}>Abrir detalhes</Card>);
    const card = screen.getByRole('button', { name: 'Abrir detalhes' });
    expect(card.tabIndex).toBe(0);
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: ' ' });
    fireEvent.keyDown(card, { key: ' ', repeat: true });
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(action).toHaveBeenCalledTimes(2);
  });

  it('não aciona o card pelo evento de teclado de um descendente', () => {
    const action = vi.fn();
    render(<Card onClick={action}><span>Detalhes</span></Card>);
    fireEvent.keyDown(screen.getByText('Detalhes'), { key: 'Enter' });
    expect(action).not.toHaveBeenCalled();
  });

  it('bloqueia o botão desabilitado ou carregando', () => {
    const action = vi.fn();
    const { rerender } = render(<Button onClick={action} disabled>Salvar</Button>);
    const button = screen.getByRole('button', { name: 'Salvar' });
    fireEvent.click(button);
    expect(action).not.toHaveBeenCalled();
    rerender(<Button onClick={action} loading>Salvar</Button>);
    expect(button.getAttribute('aria-busy')).toBe('true');
    fireEvent.click(button);
    expect(action).not.toHaveBeenCalled();
    rerender(<Button onClick={action}>Salvar</Button>);
    fireEvent.click(button);
    expect(action).toHaveBeenCalledTimes(1);
  });

  it.each(['default', 'success', 'warning', 'danger', 'info', 'muted'] as const)(
    'mantém o rótulo da variante %s',
    (variant) => {
      render(<Badge variant={variant} label="Estado fictício" />);
      expect(screen.getByText('Estado fictício')).toBeTruthy();
    },
  );

  it('preserva os centavos e oculta o valor financeiro', () => {
    const { rerender } = render(<FinancialCard label="Saldo fictício" cents={123456} />);
    expect(screen.getByText(/1\.234,56/)).toBeTruthy();
    rerender(<FinancialCard label="Saldo fictício" cents={123456} hidden />);
    expect(screen.queryByText(/1\.234,56/)).toBeNull();
    expect(screen.getByText('••••')).toBeTruthy();
  });

  it('preserva a semântica invertida da variação', () => {
    const { rerender } = render(<MetricCard label="Despesa" value="42" deltaPct={3.2} invertDelta />);
    expect(screen.getByText('3,2%').className).toContain('--q-badge-danger-fg');
    rerender(<MetricCard label="Despesa" value="42" deltaPct={-3.2} invertDelta />);
    expect(screen.getByText('3,2%').className).toContain('--q-badge-success-fg');
  });

  it('preserva título, resumo e ação do gráfico', () => {
    const action = vi.fn();
    render(<ChartCard title="Despesas por categoria no período selecionado" summary="Dados fictícios" actions={<Button onClick={action}>Filtrar</Button>}><span>Gráfico</span></ChartCard>);
    expect(screen.getByRole('heading', { name: 'Despesas por categoria no período selecionado' })).toBeTruthy();
    expect(screen.getByRole('img', { name: /Dados fictícios/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Filtrar' }));
    expect(action).toHaveBeenCalledTimes(1);
  });
});
