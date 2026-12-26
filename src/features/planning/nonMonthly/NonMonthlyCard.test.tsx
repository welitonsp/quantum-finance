import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Transaction } from '../../../shared/types/transaction';
import NonMonthlyCard from './NonMonthlyCard';
import { shiftMonth } from './nonMonthly';

let seq = 0;
function tx(date: string, cents: number, category = 'Mercado'): Transaction {
  seq += 1;
  return { id: `c${seq}`, date, type: 'saida', value_cents: cents as Centavos, category, schemaVersion: 2 } as Transaction;
}
const base = () => Array.from({ length: 12 }, (_, i) => tx(`${shiftMonth('2025-12', i)}-10`, 100_000));

describe('NonMonthlyCard', () => {
  it('mostra a reserva por mês, os próximos meses e onde houve pico', () => {
    render(<NonMonthlyCard todayISO="2026-12-24" transactions={[...base(), tx('2025-12-15', 300_000, 'Presentes'), tx('2026-01-12', 250_000, 'Educação')]} />);
    expect(screen.getByRole('heading', { name: 'Gastos que não vêm todo mês' })).toBeInTheDocument();
    expect(screen.getByText('R$ 460,00')).toBeInTheDocument();
    expect(screen.getByText(/pesou R\$ 3\.000,00 a mais em dezembro de 2025, em Presentes/)).toBeInTheDocument();
    expect(screen.getByText(/pesou R\$ 2\.500,00 a mais em janeiro de 2026, em Educação/)).toBeInTheDocument();
    expect(screen.getByText(/Passou em dez\/25/)).toBeInTheDocument();
  });

  it('sem picos diz que os gastos estão parecidos todo mês', () => {
    render(<NonMonthlyCard todayISO="2026-12-24" transactions={base()} />);
    expect(screen.getByText(/Seus gastos estão parecidos todo mês/)).toBeInTheDocument();
  });

  it('com pouco histórico não aparece', () => {
    const { container } = render(<NonMonthlyCard todayISO="2026-12-24" transactions={[tx('2026-11-10', 1_000)]} />);
    expect(container).toBeEmptyDOMElement();
  });
});
