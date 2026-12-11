import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import EmergencyFundCalculator from './EmergencyFundCalculator';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

function renderCalculator(date: Date) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(date);
  const onCreateGoal = vi.fn().mockResolvedValue('meta-ficticia');

  render(
    <EmergencyFundCalculator
      monthlyExpensesCents={100000 as Centavos}
      currentSavingsCents={25000 as Centavos}
      onCreateGoal={onCreateGoal}
    />,
  );

  return onCreateGoal;
}

function createGoal() {
  fireEvent.click(screen.getByRole('button', { name: 'Criar meta de reserva' }));
}

describe('prazo civil da meta de reserva', () => {
  it('mantém o dia do aparelho mesmo quando o UTC já virou', async () => {
    const onCreateGoal = renderCalculator(new Date(2026, 11, 10, 22, 30));
    createGoal();
    await waitFor(() => expect(onCreateGoal).toHaveBeenCalledWith(expect.objectContaining({
      deadline: '2027-06-10',
      targetCents: 600000,
      currentCents: 25000,
    })));
  });

  it('preserva o período escolhido, o valor-alvo e a reserva existente', async () => {
    const onCreateGoal = renderCalculator(new Date(2026, 11, 10, 22, 30));
    fireEvent.change(screen.getByRole('slider', { name: 'Meses de cobertura' }), { target: { value: '9' } });
    createGoal();
    await waitFor(() => expect(onCreateGoal).toHaveBeenCalledWith(expect.objectContaining({
      name: 'Reserva de Emergência (9 meses)',
      deadline: '2027-09-10',
      targetCents: 900000,
      currentCents: 25000,
    })));
    expect(onCreateGoal).toHaveBeenCalledTimes(1);
  });

  it('mantém o mesmo prazo calculado ao meio-dia', async () => {
    const onCreateGoal = renderCalculator(new Date(2026, 11, 10, 12));
    createGoal();
    await waitFor(() => expect(onCreateGoal).toHaveBeenCalledWith(expect.objectContaining({
      deadline: '2027-06-10',
    })));
  });
});
