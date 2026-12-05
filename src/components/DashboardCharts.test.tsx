import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import DashboardCharts from './DashboardCharts';
import { PrivacyProvider, usePrivacy } from '../contexts/PrivacyContext';
import { formatCurrency } from '../utils/formatters';

vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal<typeof import('recharts')>();
  return { ...original, ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div> };
});

const timeline = [{ date: '2026-11-09', income: 1260.07, expense: 310.42 }];
const currencyText = (reais: number) => formatCurrency(reais).replace(/\s+/g, ' ');
const categories = [{ name: 'Alimentação de teste', value: 310.42, color: '#2563eb' }];

function Toggle() {
  const { togglePrivacy } = usePrivacy();
  return <button onClick={togglePrivacy}>Alternar privacidade</button>;
}

function renderCharts(timelineData = timeline, categoryData = categories) {
  return render(
    <PrivacyProvider>
      <Toggle />
      <DashboardCharts timelineData={timelineData} categoryData={categoryData} />
    </PrivacyProvider>,
  );
}

describe('Gráficos do Dashboard P5', () => {
  beforeEach(() => localStorage.removeItem('quantum_privacy_mode'));

  it('exibe os mesmos centavos nos dados tabulares, fora da imagem', () => {
    renderCharts();
    const summary = screen.getByText('Ver valores por dia');
    fireEvent.click(summary);
    // JSDOM não simula a ação nativa de abrir <details> em todas as versões.
    summary.closest('details')!.open = true;
    const table = screen.getByRole('table', { name: 'Receitas e despesas por dia' });
    expect(within(table).getByText('09/11/2026')).toBeInTheDocument();
    expect(within(table).getByText(currencyText(1260.07))).toBeInTheDocument();
    expect(within(table).getByText(currencyText(310.42))).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Valores por categoria' });
    expect(within(list).getByText('Alimentação de teste')).toBeInTheDocument();
    expect(within(list).getByText(currencyText(310.42))).toBeInTheDocument();
    expect(screen.getByRole('img', { name: /linha tracejada/ })).toBeInTheDocument();
    expect(table.closest('[role="img"]')).toBeNull();
  });

  it('não monta gráficos, nomes de categoria ou valores enquanto a privacidade está ativa', () => {
    renderCharts();
    fireEvent.click(screen.getByRole('button', { name: 'Alternar privacidade' }));
    expect(screen.getByText('Gráficos ocultos no modo privacidade.')).toBeInTheDocument();
    expect(screen.queryByText('Alimentação de teste')).not.toBeInTheDocument();
    expect(screen.queryByText(currencyText(310.42))).not.toBeInTheDocument();
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Alternar privacidade' }));
    expect(screen.getByText('Alimentação de teste')).toBeInTheDocument();
  });

  it('diferencia período vazio de evolução sem despesas', () => {
    const { unmount } = renderCharts([], []);
    expect(screen.getByText('Nenhuma transação no período selecionado.')).toBeInTheDocument();
    unmount();
    renderCharts(timeline, []);
    expect(screen.getByText('Sem despesas no período selecionado.')).toBeInTheDocument();
    expect(screen.getByText('Ver valores por dia')).toBeInTheDocument();
  });
});
