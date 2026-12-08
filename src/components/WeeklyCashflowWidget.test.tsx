import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import WeeklyCashflowWidget from './WeeklyCashflowWidget';
import { useWeeklyCashflow, type WeekBucket } from '../hooks/useWeeklyCashflow';
import type { RecurringTask } from '../shared/types/transaction';
import { toCentavos } from '../shared/types/money';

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

describe('Vencimentos cadastrados no Fluxo de Caixa Semanal', () => {
  afterEach(() => vi.useRealTimers());

  function fixture(description: string, dueDay: number, value: number, type: 'entrada' | 'saida' = 'saida'): RecurringTask {
    return { id: description, description, dueDay, value, value_cents: toCentavos(value), type, active: true, category: 'Outros' };
  }

  function Agenda({ tasks }: { tasks: RecurringTask[] }) {
    const { weeks: result, futureEvents } = useWeeklyCashflow([], tasks);
    return <WeeklyCashflowWidget weeks={result} futureEvents={futureEvents} historyNotice="Histórico incompleto" recurringNotice={undefined} />;
  }

  it('seleciona despesas antes do limite e soma só os cinco itens exibidos', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12));
    const incomes = Array.from({ length: 8 }, (_, i) => fixture(`Receita ${i + 1}`, i + 1, 100, 'entrada'));
    const expenses = [
      fixture('Vencimento 6', 14, 500),
      fixture('Vencimento 1', 9, 89.35),
      fixture('Vencimento 2', 10, 20),
      fixture('Vencimento 3', 11, 10.50),
      fixture('Vencimento 4', 12, 30),
      fixture('Vencimento 5', 13, 50),
    ];
    render(<Agenda tasks={[...incomes, ...expenses]} />);
    const agenda = screen.getByRole('region', { name: 'Próximos vencimentos cadastrados' });
    expect(agenda).toHaveTextContent(/Total dos itens exibidos:\s*R\$\s199,85/);
    expect(screen.getAllByRole('listitem').map(item => item.textContent?.match(/Vencimento \d/)?.[0]))
      .toEqual(['Vencimento 1', 'Vencimento 2', 'Vencimento 3', 'Vencimento 4', 'Vencimento 5']);
    expect(agenda).not.toHaveTextContent(/Receita|Vencimento 6/);
    expect(screen.getByText('+7 outros vencimentos cadastrados')).toBeInTheDocument();
  });

  it('não chama receitas futuras de vencimentos', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 5, 1, 12));
    render(<Agenda tasks={[fixture('Salário', 5, 1000, 'entrada')]} />);
    expect(screen.queryByText(/Próximos vencimentos/)).not.toBeInTheDocument();
  });
});
