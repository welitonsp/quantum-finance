// Cartão Plano do mês: montar pelas médias, repetir o mês passado, incluir o
// que ficou fora e aviso de lançamentos atrasados. Dados fictícios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import MonthPlanCard from './MonthPlanCard';
import type { PlanBudget } from './monthPlan';

let seq = 0;
function tx(date: string, type: 'entrada' | 'saida', cents: number, category: string): Transaction {
  seq += 1;
  return { id: `t${seq}`, date, type, value_cents: cents as Centavos, category, description: `item ${seq}` } as Transaction;
}
const history: Transaction[] = [
  tx('2026-09-05', 'entrada', 1_000_000, 'Salário'),
  tx('2026-10-05', 'entrada', 1_000_000, 'Salário'),
  tx('2026-11-05', 'entrada', 1_000_000, 'Salário'),
  tx('2026-09-10', 'saida', 300_000, 'Alimentação'),
  tx('2026-10-10', 'saida', 300_000, 'Alimentação'),
  tx('2026-11-10', 'saida', 300_000, 'Alimentação'),
  tx('2026-11-20', 'saida', 150_000, 'Lazer'),
];
const b = (category: string, month: string, cents: number): PlanBudget => ({ id: `${category}-${month}`, category, month, targetAmountCents: cents });

function renderCard(props: Partial<Parameters<typeof MonthPlanCard>[0]> = {}) {
  const addBudget = vi.fn().mockResolvedValue(undefined);
  render(
    <MonthPlanCard transactions={history} budgets={[]} month="2026-12" todayISO="2026-12-05" addBudget={addBudget} {...props} />,
  );
  return addBudget;
}

describe('MonthPlanCard — sem plano', () => {
  it('mostra renda típica, gasto médio e sobra prevista', () => {
    renderCard();
    const tiles = screen.getByTestId('month-plan-tiles');
    expect(within(tiles).getByText('Renda de um mês típico')).toBeInTheDocument();
    expect(within(tiles).getByText(/10\.000,00/)).toBeInTheDocument();
    expect(within(tiles).getByText(/3\.500,00/)).toBeInTheDocument();
    expect(within(tiles).getByText(/6\.500,00/)).toBeInTheDocument();
  });

  it('monta pelas médias, deixa mudar o valor e grava só ao tocar em criar', async () => {
    const addBudget = renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Montar com minhas médias/ }));
    expect(screen.getAllByTestId('month-plan-row')).toHaveLength(2);
    expect(addBudget).not.toHaveBeenCalled();

    fireEvent.change(screen.getByLabelText('Limite de Alimentação'), { target: { value: '2.800,50' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Lazer/ }));
    fireEvent.click(screen.getByRole('button', { name: /Criar plano de dezembro \(1 limite\)/ }));

    await waitFor(() => expect(addBudget).toHaveBeenCalledTimes(1));
    expect(addBudget).toHaveBeenCalledWith({ category: 'Alimentação', targetAmount: 2800.5, month: '2026-12', period: 'monthly' });
    expect(await screen.findByRole('status')).toHaveTextContent('Plano de dezembro criado com 1 limite.');
  });

  it('valor inválido trava o botão de criar', () => {
    renderCard();
    fireEvent.click(screen.getByRole('button', { name: /Montar com minhas médias/ }));
    fireEvent.change(screen.getByLabelText('Limite de Lazer'), { target: { value: 'abc' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Confira os valores');
    expect(screen.getByRole('button', { name: /Criar plano/ })).toBeDisabled();
  });

  it('repete o plano do mês passado com um toque', async () => {
    const addBudget = renderCard({ budgets: [b('Alimentação', '2026-11', 290_000), b('Lazer', '2026-11', 50_000)] });
    fireEvent.click(screen.getByRole('button', { name: /Repetir novembro \(R\$\s?3\.400,00\)/ }));
    await waitFor(() => expect(addBudget).toHaveBeenCalledTimes(2));
    expect(addBudget).toHaveBeenNthCalledWith(1, { category: 'Alimentação', targetAmount: 2900, month: '2026-12', period: 'monthly' });
  });

  it('avisa quando uma gravação falha', async () => {
    const addBudget = vi.fn().mockRejectedValue(new Error('x'));
    renderCard({ addBudget, budgets: [b('Lazer', '2026-11', 50_000)] });
    fireEvent.click(screen.getByRole('button', { name: /Repetir novembro/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não deu para criar todos os limites');
  });
});

describe('MonthPlanCard — com plano', () => {
  const december = [...history, tx('2026-12-02', 'saida', 250_000, 'Alimentação'), tx('2026-12-03', 'saida', 40_000, 'Saúde')];

  it('mostra planejado, gasto, quanto cabe e a categoria perto do limite', () => {
    renderCard({ transactions: december, budgets: [b('Alimentação', '2026-12', 300_000)] });
    expect(screen.getByText('Planejado')).toBeInTheDocument();
    expect(screen.getByText('Ainda cabe')).toBeInTheDocument();
    expect(within(screen.getByTestId('month-plan-alerts')).getByText(/restam/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Montar com minhas médias/ })).not.toBeInTheDocument();
  });

  it('inclui no plano o gasto que ficou sem limite', async () => {
    const addBudget = renderCard({ transactions: december, budgets: [b('Alimentação', '2026-12', 300_000)] });
    const outside = screen.getByTestId('month-plan-outside');
    expect(outside).toHaveTextContent('Fora do plano');
    fireEvent.click(within(outside).getByRole('button', { name: /Incluir Saúde no plano/ }));
    await waitFor(() => expect(addBudget).toHaveBeenCalledWith({ category: 'Saúde', targetAmount: 400, month: '2026-12', period: 'monthly' }));
  });

  it('avisa quando o último lançamento tem mais de 7 dias', () => {
    renderCard({ transactions: december, budgets: [b('Alimentação', '2026-12', 300_000)], todayISO: '2026-12-23' });
    expect(screen.getByTestId('month-plan-stale')).toHaveTextContent('até 03/12');
  });

  it('não mostra nada enquanto carrega', () => {
    const { container } = render(
      <MonthPlanCard transactions={history} budgets={[]} loading month="2026-12" todayISO="2026-12-05" addBudget={vi.fn()} />,
    );
    expect(container).toBeEmptyDOMElement();
  });
});
