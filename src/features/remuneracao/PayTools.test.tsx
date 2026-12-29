import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import PayTools from './PayTools';
import PayrollImpact from '../ir/PayrollImpact';

const sheet = {
  reference: '2026-12', gross: 1000000 as Centavos, discounts: 280000 as Centavos, net: 720000 as Centavos,
  items: [{ code: '900001', description: 'Parcela', quantity: '11 de 12', nature: 'Desconto' as const, cents: 10000 as Centavos }],
};
function fill(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

it('compara o reajuste e o IR mensal sem modificar a folha', async () => {
  render(<PayTools sheet={sheet} />);
  fireEvent.click(screen.getByText('Simular reajuste e extras'));
  await screen.findByLabelText('Base do reajuste (R$)');
  fill('Base do reajuste (R$)', '10.000,00');
  fill('Reajuste ou promoção (%)', '10');
  fill('Novos descontos, IR e previdência (R$)', '350');
  expect(screen.getByText(/Líquido do cenário/).textContent).toContain('7.850,00');
  fireEvent.click(screen.getByText('Estimar o IR mensal só do reajuste'));
  fill('Tributável mensal antes do reajuste (R$)', '10000');
  fill('Dependentes na folha', '0');
  fill('Previdência dedutível atual (R$)', '0');
  fill('Aumento da previdência dedutível (R$)', '0');
  expect(screen.getByText(/Variação estimada do IRRF/).textContent).toContain('725,00');
  expect(sheet.net).toBe(720000);
});

it('libera a parcela no mês seguinte ao último desconto', async () => {
  render(<PayTools sheet={sheet} />);
  fireEvent.click(screen.getByText('Quando terminam as parcelas?'));
  expect((await screen.findByText(/01\/2027 · libera/)).parentElement?.textContent).toContain('7.200,00');
  expect(screen.getByText(/02\/2027 · libera/).parentElement?.textContent).toContain('7.300,00');
});

it('mostra o efeito de um extra somente após informar as retenções', async () => {
  render(<PayrollImpact input={{ calendarYear: 2026, taxableIncomeCents: 9600000, withholdingCents: 1440000 }} />);
  fireEvent.click(screen.getByText(/Quanto sobra de um aumento/));
  await screen.findByLabelText('Acréscimo tributável no ano (R$)');
  fill('Acréscimo tributável no ano (R$)', '1000');
  expect(screen.queryByText(/Ganho após previdência/)).toBeNull();
  fill('IR retido adicional (R$)', '200');
  fill('Previdência oficial dedutível adicional (R$)', '0');
  expect(screen.getByText(/Ganho após previdência/).textContent).toContain('725,00');
});
