import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import DebtModule from './DebtModule';

vi.mock('../../hooks/useDebts', () => ({
  useDebts: () => ({
    debts: [],
    loading: false,
    addDebt: vi.fn(),
    updateDebt: vi.fn(),
    deleteDebt: vi.fn(),
  }),
}));
vi.mock('../../shared/components/ui', () => ({ LoadingPage: () => null }));

const openDebtForm = () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar Dívida' }));
const startDate = () => screen.getByLabelText('Data de início');

describe('Nova Dívida — data de início', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('preenche a data civil local ao abrir à noite', () => {
    render(<DebtModule uid="fixture" />);
    openDebtForm();
    expect(startDate()).toHaveValue('2026-12-10');
  });

  it('recalcula a data ao reabrir depois da meia-noite sem recarregar a tela', () => {
    render(<DebtModule uid="fixture" />);
    openDebtForm();
    const firstDefault = (startDate() as HTMLInputElement).value;
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));
    vi.setSystemTime(new Date(2026, 11, 11, 0, 30));
    openDebtForm();
    expect(startDate()).not.toHaveValue(firstDefault);
    expect(startDate()).toHaveValue('2026-12-11');
  });

  it('preserva a data escolhida quando a tela renderiza novamente com o modal aberto', () => {
    const view = render(<DebtModule uid="fixture" />);
    openDebtForm();
    fireEvent.change(startDate(), { target: { value: '2026-11-28' } });
    vi.setSystemTime(new Date(2026, 11, 11, 0, 30));
    view.rerender(<DebtModule uid="fixture" />);
    expect(startDate()).toHaveValue('2026-11-28');
  });
});
