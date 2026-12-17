import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import PayslipOverview, { payslipSlices } from './PayslipOverview';

const c = (n: number) => n as Centavos;
const item = (code: string, description: string, nature: 'Provento' | 'Desconto', cents: number, quantity: string | null = null) =>
  ({ code, description, nature, cents: c(cents), quantity });
const preview = {
  reference: '2031-03', gross: c(1000000), discounts: c(400000), net: c(600000),
  items: [
    item('900001', 'Base fictícia', 'Provento', 1000000),
    item('900010', 'Retenção A', 'Desconto', 150000),
    item('900011', 'Retenção B', 'Desconto', 100000),
    item('900012', 'Retenção C', 'Desconto', 90000, '3 de 10'),
    item('900013', 'Retenção D', 'Desconto', 40000),
    item('900014', 'Retenção E', 'Desconto', 20000),
  ],
} as never;
const brl = (v: Centavos) => `R$ ${v}`;

describe('Resumo visual do contracheque', () => {
  it('mostra o líquido e agrupa os três maiores descontos, somando o resto em Outros', () => {
    expect(payslipSlices(preview).map(s => [s.label, s.cents])).toEqual([
      ['Líquido', 600000], ['Retenção A', 150000], ['Retenção B', 100000], ['Retenção C', 90000], ['Outros descontos', 60000],
    ]);
  });

  it('mostra o holerite com vencimentos e descontos separados e a quantidade da rubrica', () => {
    render(<PayslipOverview preview={preview} format={brl} />);
    expect(screen.getByRole('status').textContent).toBe('Totais conferidos até o centavo.');
    expect(screen.getByText('03/2031')).toBeTruthy();
    const group = screen.getByRole('group', { name: 'Rubricas conferidas' });
    const earnings = within(group).getByRole('region', { name: 'Vencimentos' });
    const discounts = within(group).getByRole('region', { name: 'Descontos' });
    expect(within(earnings).getByText('Base fictícia')).toBeTruthy();
    expect(within(discounts).getByText('· 3 de 10').parentElement?.textContent).toBe('Retenção C · 3 de 10');
    expect(within(discounts).queryByText('Base fictícia')).toBeNull();
  });
});
