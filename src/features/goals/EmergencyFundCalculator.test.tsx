import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import EmergencyFundCalculator from './EmergencyFundCalculator';
import type { Centavos } from '../../shared/types/money';

describe('EmergencyFundCalculator', () => {
  it('mostra meta, atual e falta em reais a partir de centavos (sem dividir por 100 duas vezes)', () => {
    // despesa de R$ 2.000/mês, 6 meses → meta R$ 12.000; guardado R$ 3.000; falta R$ 9.000
    render(
      <EmergencyFundCalculator
        monthlyExpensesCents={200000 as Centavos}
        currentSavingsCents={300000 as Centavos}
        onCreateGoal={vi.fn()}
      />,
    );
    const norm = (s: string | null) => (s ?? '').replace(/\u00a0/g, ' ');
    const texts = screen.getAllByText(/R\$/).map(el => norm(el.textContent));
    expect(texts).toEqual(expect.arrayContaining(['R$ 12.000,00', 'R$ 3.000,00', 'R$ 9.000,00']));
  });
});
