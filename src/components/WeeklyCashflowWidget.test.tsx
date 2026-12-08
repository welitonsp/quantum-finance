import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import WeeklyCashflowWidget from './WeeklyCashflowWidget';
import type { WeekBucket } from '../hooks/useWeeklyCashflow';

const weeks: WeekBucket[] = [
  { label: '08/06', startDate: '2026-06-08', endDate: '2026-06-14', expenseCents: 20000, incomeCents: 0, isForecast: false },
  { label: '15/06', startDate: '2026-06-15', endDate: '2026-06-21', expenseCents: 10050, incomeCents: 0, isForecast: false },
  { label: '22/06', startDate: '2026-06-22', endDate: '2026-06-28', expenseCents: 100, incomeCents: 0, isForecast: false },
  { label: '29/06', startDate: '2026-06-29', endDate: '2026-07-05', expenseCents: 9075, incomeCents: 2000, isForecast: true },
  { label: '06/07', startDate: '2026-07-06', endDate: '2026-07-12', expenseCents: 5025, incomeCents: 0, isForecast: true },
];

function renderWeekly(weeklyData = weeks) {
  return render(<WeeklyCashflowWidget weeks={weeklyData} futureEvents={[]} historyNotice={undefined} recurringNotice={undefined} />);
}

describe('Fluxo de Caixa Semanal', () => {
  it('compara as duas semanas encerradas, não a semana em curso', () => {
    renderWeekly();
    expect(screen.getByText(/Gastos: 15\/06 a 21\/06/)).toHaveTextContent(
      /Gastos: 15\/06 a 21\/06 vs\. 08\/06 a 14\/06 · -R\$\s99,50/,
    );
  });

  it('não mostra comparação se não houver duas semanas encerradas', () => {
    renderWeekly(weeks.slice(1));
    expect(screen.queryByText(/Gastos:/)).not.toBeInTheDocument();
  });

  it.each([
    [2000, /-R\$\s121,00/],
    [20000, /\+R\$\s59,00/],
    [14100, /^R\$\s0,00$/],
  ] as const)('preserva sinal, reais e centavos do resultado estimado (%s)', (incomeCents, expected) => {
    renderWeekly(weeks.map((week, i) => i === 3 ? { ...week, incomeCents } : week));
    expect(screen.getByText('Resultado estimado em 2 semanas')).toBeInTheDocument();
    expect(screen.getByText(expected)).toBeInTheDocument();
  });

  it('não arredonda um déficit sub-real para zero reais', () => {
    renderWeekly(weeks.map((week, i) => i === 3 ? { ...week, incomeCents: 14075 } : week));
    expect(screen.getByText(/-R\$\s0,25/)).toBeInTheDocument();
  });
});
