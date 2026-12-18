import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import IRPage from './IRPage';

vi.mock('../../hooks/useAllTransactions', () => ({
  useAllTransactions: () => ({ transactions: [], loading: false, error: null, reload: vi.fn() }),
}));
vi.mock('./AnnualAdjustmentPanel', () => ({
  default: () => <label>Rendimento fictício <input /></label>,
}));

describe('Navegação do IRPF', () => {
  it('separa a simulação do informe e preserva o que foi digitado', () => {
    render(<IRPage uid="synthetic-user" />);
    const planning = screen.getByRole('button', { name: /Simulação anual/ });
    const report = screen.getByRole('button', { name: /Informe de movimentações/ });
    expect(planning).toHaveAttribute('aria-pressed', 'true');
    expect(screen.queryByRole('combobox')).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox', { name: 'Rendimento fictício' }), { target: { value: '125,80' } });
    fireEvent.click(report);
    expect(report).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('combobox', { name: 'Ano-calendário do informe' })).toBeVisible();
    expect(screen.queryByRole('textbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
    fireEvent.click(planning);
    expect(screen.getByRole('textbox', { name: 'Rendimento fictício' })).toHaveValue('125,80');
  });
});
