// QA01 — Indicadores do mês: o que cada cartão mostra e quando a projeção aparece.
// O cálculo (useFinancialKPIs) tem testes próprios; aqui ele é fixado.
import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FinancialKPIs } from '../hooks/useFinancialKPIs';
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';

const kpis = vi.hoisted(() => ({
  value: { totalIncome: 0, totalExpense: 0, balance: 0, burnRate: 0, projectedBalance: 0 } as FinancialKPIs,
  calls: [] as unknown[][],
}));

vi.mock('../hooks/useFinancialKPIs', () => ({
  useFinancialKPIs: (...args: unknown[]) => { kpis.calls.push(args); return kpis.value; },
}));
// O CountUp real anima; aqui ele mostra direto o valor final pelo mesmo formatador.
vi.mock('react-countup', () => ({
  default: ({ end, formattingFn }: { end: number; formattingFn: (n: number) => string }) => <span>{formattingFn(end)}</span>,
}));

import KPICards from './KPICards';

const txs: Transaction[] = [];
const card = (label: string) => screen.getByText(label).closest('div.rounded-2xl') as HTMLElement;
const text = (el: HTMLElement) => el.textContent!.replace(/\s/g, ' ');

beforeEach(() => {
  kpis.calls = [];
  kpis.value = { totalIncome: 0, totalExpense: 0, balance: 0, burnRate: 0, projectedBalance: 0 };
});

describe('KPICards', () => {
  it('mostra receita, despesa, resultado e projeção do mês corrente em reais', () => {
    kpis.value = { totalIncome: 5000, totalExpense: 3200.5, balance: 1799.5, burnRate: 200.03, projectedBalance: 650 };
    render(<KPICards transactions={txs} currentPeriod />);
    expect(screen.getByRole('region', { name: 'Indicadores do mês' })).toBeInTheDocument();
    expect(text(card('Receita do Mês'))).toContain('R$ 5.000,00');
    expect(text(card('Despesa do Mês'))).toContain('R$ 3.200,50');
    expect(text(card('Despesa do Mês'))).toContain('R$ 200,03/dia');
    expect(text(card('Resultado do mês'))).toContain('R$ 1.799,50');
    expect(text(card('Resultado projetado (fim do mês)'))).toContain('R$ 650,00');
    expect(text(card('Resultado projetado (fim do mês)'))).toContain('Estimativa pelo ritmo de despesas');
  });

  it('mostra o sinal de menos antes do R$ e marca o resultado negativo', () => {
    kpis.value = { totalIncome: 1000, totalExpense: 2234.5, balance: -1234.5, burnRate: 74.48, projectedBalance: -2100 };
    render(<KPICards transactions={txs} currentPeriod />);
    const result = card('Resultado do mês');
    expect(text(result)).toContain('-R$ 1.234,50');
    expect(result.className).toContain('border-red-500/20');
    const projected = card('Resultado projetado (fim do mês)');
    expect(text(projected)).toContain('-R$ 2.100,00');
    expect(projected.className).toContain('border-amber-500/20');
  });

  it('em mês passado não mostra projeção nem gasto por dia', () => {
    kpis.value = { totalIncome: 5000, totalExpense: 3000, balance: 2000, burnRate: 100, projectedBalance: 2000 };
    render(<KPICards transactions={txs} currentPeriod={false} />);
    expect(screen.queryByText('Resultado projetado (fim do mês)')).not.toBeInTheDocument();
    expect(screen.queryByText(/\/dia/)).not.toBeInTheDocument();
    expect(screen.getByText('Resultado do mês')).toBeInTheDocument();
  });

  it('no mês corrente sem nenhum lançamento esconde a projeção, mas mostra se há receita recorrente a cair', () => {
    const { rerender } = render(<KPICards transactions={txs} currentPeriod />);
    expect(screen.queryByText('Resultado projetado (fim do mês)')).not.toBeInTheDocument();
    expect(screen.queryByText(/\/dia/)).not.toBeInTheDocument();

    kpis.value = { ...kpis.value, projectedBalance: 4500 };
    rerender(<KPICards transactions={txs} currentPeriod pendingIncomeCents={450000 as Centavos} />);
    expect(text(card('Resultado projetado (fim do mês)'))).toContain('R$ 4.500,00');
    // A receita a cair vai para o cálculo, que só a usa na projeção.
    expect(kpis.calls[kpis.calls.length - 1]).toEqual([txs, undefined, 450000]);
  });
});
