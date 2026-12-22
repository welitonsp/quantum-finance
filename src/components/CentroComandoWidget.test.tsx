import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ComponentProps } from 'react';
import type { RecurringTask } from '../shared/types/transaction';

vi.mock('../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage: vi.fn() }) }));
import CentroComandoWidget from './CentroComandoWidget';

const today = new Date();
const tasks = Array.from({ length: 5 }, (_, i) => ({
  id: `t${i}`, description: `Conta ${i}`, value_cents: 1000, type: 'saida', category: 'Outros',
  frequency: 'mensal', dueDay: today.getDate(), active: true,
})) as unknown as RecurringTask[];

describe('CentroComandoWidget', () => {
  it('mostra três alertas e abre o resto sob demanda', () => {
    const props = { budgetAlerts: [], recurringTasks: tasks, recurringStatus: 'ready', cards: [], cardsStatus: 'ready', invoiceHistoryReady: true, loading: false };
    render(<CentroComandoWidget {...props as unknown as ComponentProps<typeof CentroComandoWidget>} />);
    expect(screen.getAllByText(/Despesa fixa/)).toHaveLength(3);
    expect(screen.getByText('5 alertas urgentes')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Ver mais 2' }));
    expect(screen.getAllByText(/Despesa fixa/)).toHaveLength(5);
    expect(screen.getByRole('button', { name: 'Mostrar menos' })).toHaveAttribute('aria-expanded', 'true');
  });
});
