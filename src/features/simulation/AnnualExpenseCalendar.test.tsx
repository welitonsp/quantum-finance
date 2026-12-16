// D7 — receitas anuais ficam fora da projeção do Gêmeo e a tela avisa. Dados fictícios.
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import AnnualExpenseCalendar from './AnnualExpenseCalendar';
import type { RecurringTask } from '../../shared/types/transaction';

const task = (over: Partial<RecurringTask>): RecurringTask => ({
  id: 'r1', description: 'Fictícia', value: 0, value_cents: 150000 as never, category: 'Outros',
  dueDay: 20, dueMonth: 12, active: true, frequency: 'anual', type: 'saida', ...over,
}) as RecurringTask;

describe('AnnualExpenseCalendar — receitas anuais', () => {
  it('só receita anual: mostra o aviso de que a projeção não a inclui', () => {
    render(<AnnualExpenseCalendar tasks={[task({ id: 'r13', description: '13º fictício', type: 'entrada' })]} />);
    expect(screen.getByRole('region', { name: 'Receitas anuais' })).toHaveTextContent('Há 1 receita anual cadastrada');
    expect(screen.getByText(/não agenda receitas anuais/)).toBeInTheDocument();
  });

  it('despesa e receita anuais: lista a despesa e avisa sobre a receita', () => {
    render(<AnnualExpenseCalendar tasks={[task({}), task({ id: 'r13', type: 'entrada' }), task({ id: 'r14', type: 'entrada' })]} />);
    expect(screen.getByRole('region', { name: 'Próximas despesas anuais' })).toHaveTextContent('Há 2 receitas anuais cadastradas');
  });

  it('sem cadastros anuais (ou só receita inativa) não mostra nada', () => {
    const { container } = render(<AnnualExpenseCalendar tasks={[task({ type: 'entrada', active: false })]} />);
    expect(container).toBeEmptyDOMElement();
  });

  it('tarefa anual sem tipo ou transferência não conta como receita', () => {
    const { container } = render(<AnnualExpenseCalendar tasks={[
      { ...task({ id: 'sem-tipo' }), type: undefined } as unknown as RecurringTask,
      task({ id: 'transf', type: 'transferencia' as never }),
    ]} />);
    expect(screen.queryByText(/receita anual/)).not.toBeInTheDocument();
    expect(container).toBeEmptyDOMElement();
  });

  it('tipo legado "receita" também conta como receita anual', () => {
    render(<AnnualExpenseCalendar tasks={[task({ id: 'r13', type: 'receita' as never })]} />);
    expect(screen.getByText(/Há 1 receita anual cadastrada/)).toBeInTheDocument();
  });
});
