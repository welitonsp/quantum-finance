// QA01 — Previsão de saldo em 30 dias: o que o card mostra para cada situação.
// A projeção (useForecast) tem testes próprios; aqui o resultado é fixado.
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UseForecastResult } from '../hooks/useForecast';
import type { DailyBalance } from '../lib/cashflowTimeline';
import type { ForecastEvent } from '../features/simulation/forecastMonteCarlo';
import type { Transaction } from '../shared/types/transaction';

const forecast = vi.hoisted(() => ({ value: {} as UseForecastResult, calls: [] as unknown[][] }));

vi.mock('../hooks/useForecast', () => ({
  useForecast: (...args: unknown[]) => { forecast.calls.push(args); return forecast.value; },
}));
vi.mock('../contexts/ThemeContext', () => ({ useTheme: () => ({ theme: 'light' }) }));
vi.mock('react-countup', () => ({
  default: ({ end, formattingFn }: { end: number; formattingFn: (n: number) => string }) => <span>{formattingFn(end)}</span>,
}));
vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal<typeof import('recharts')>();
  return { ...original, ResponsiveContainer: ({ children }: { children: ReactNode }) => <div data-testid="grafico">{children}</div> };
});

import ForecastWidget from './ForecastWidget';

function base(over: Partial<UseForecastResult> = {}): UseForecastResult {
  return {
    points: [
      { date: '2026-12-17', balance: 1000 },
      { date: '2026-12-18', balance: 900 },
      { date: '2026-12-19', balance: 1200 },
    ],
    finalBalance: 1200,
    minBalance: 900,
    health: 'good',
    p5: 700, p10: 800, p50: 1150, p90: 1500, p95: 1600,
    survivalRate: 97,
    ruinProbability: 3,
    riskLevel: 'safe',
    insight: '',
    mcLoading: false,
    mcError: false,
    burnRate: 0,
    expectedIncome: 0,
    volatility: 0,
    ...over,
  } as UseForecastResult;
}

const txs: Transaction[] = [];
const timeline: DailyBalance[] = [];
const events: ForecastEvent[] = [];
const isRegisteredBill = () => false;
const inputs = { transactions: txs, timeline, events, isRegisteredBill };
const norm = (s: string | null) => (s ?? '').replace(/\s/g, ' ');

beforeEach(() => {
  forecast.calls = [];
  forecast.value = base();
});

describe('ForecastWidget', () => {
  it('mostra o saldo em 30 dias, a variação, a saúde e os cenários da simulação', () => {
    render(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(forecast.calls[0]).toEqual([txs, 1000, timeline, events, true, isRegisteredBill]);
    const body = norm(document.body.textContent);
    expect(body).toContain('Saldo em 30 dias');
    expect(body).toContain('R$ 1.200,00');
    expect(screen.getByText('Saudável')).toBeInTheDocument();
    expect(body).toContain('+R$ 200,00');
    expect(screen.getByText('97%')).toBeInTheDocument();
    expect(body).toContain('P10 R$ 800,00');
    expect(body).toContain('P50 R$ 1.150,00');
    expect(body).toContain('P90 R$ 1.500,00');
    expect(body).toContain('Saldo mínimo projetado');
    expect(body).toContain('R$ 900,00');
    expect(screen.queryByText(/risco de caixa negativo/)).not.toBeInTheDocument();
    expect(screen.getByTestId('grafico')).toBeInTheDocument();
  });

  it('com queda e saldo mínimo negativo, mostra o alerta e a variação sem sinal de mais', () => {
    forecast.value = base({ finalBalance: -150, minBalance: -320.5, health: 'danger', riskLevel: 'critical', survivalRate: 12 });
    render(<ForecastWidget {...inputs} currentBalance={500} />);
    expect(screen.getByText('Risco')).toBeInTheDocument();
    const body = norm(document.body.textContent);
    expect(body).toMatch(/-\s?R\$ 650,00/);
    expect(body).not.toContain('+-');
    expect(norm(screen.getByText(/risco de caixa negativo/).textContent)).toMatch(/Saldo mínimo projetado: -\s?R\$ 320,50/);
    expect(screen.getByText('12%')).toBeInTheDocument();
  });

  it('marca atenção quando a saúde é intermediária', () => {
    forecast.value = base({ health: 'warning', riskLevel: 'attention' });
    render(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(screen.getByText('Atenção')).toBeInTheDocument();
  });

  it('variação zero conta como estável, com sinal de mais', () => {
    forecast.value = base({ finalBalance: 1000 });
    render(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(norm(document.body.textContent)).toContain('+R$ 0,00');
  });

  it('enquanto a simulação roda não mostra os cenários; se falhar, avisa sem quebrar o card', () => {
    forecast.value = base({ mcLoading: true });
    const { rerender } = render(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(screen.queryByText(/P50/)).not.toBeInTheDocument();
    expect(screen.queryByText('Simulação probabilística indisponível.')).not.toBeInTheDocument();

    forecast.value = base({ mcError: true });
    rerender(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(screen.getByRole('status')).toHaveTextContent('Simulação probabilística indisponível.');
    expect(screen.queryByText(/P50/)).not.toBeInTheDocument();
    expect(screen.getByText('Saldo mínimo projetado')).toBeInTheDocument();
  });

  it('sem dados para projetar, mostra o aviso e esconde gráfico, simulação e mínimo', () => {
    forecast.value = base({ points: [], finalBalance: 1000, minBalance: 1000 });
    render(<ForecastWidget {...inputs} currentBalance={1000} />);
    expect(screen.getByText('Dados insuficientes para projeção.')).toBeInTheDocument();
    expect(screen.queryByTestId('grafico')).not.toBeInTheDocument();
    expect(screen.queryByText(/P50/)).not.toBeInTheDocument();
    expect(screen.queryByText('Saldo mínimo projetado')).not.toBeInTheDocument();
  });
});
