import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import PayTools, { HistoryInsights } from './PayTools';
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
  expect(screen.getByText(/Fim de parcelas/).textContent).toContain('02/2027');
  expect(screen.getByText(/por mês se/).textContent).toContain('100,00');
  fireEvent.click(screen.getByText('Calendário de parcelas'));
  expect((await screen.findByText(/01\/2027 · libera/)).parentElement?.textContent).toContain('7.200,00');
  expect(screen.getByText(/02\/2027 · libera/).parentElement?.textContent).toContain('7.300,00');
});

it('mostra o efeito de um extra somente após informar as retenções', async () => {
  render(<PayrollImpact input={{ calendarYear: 2026, taxableIncomeCents: 9600000, withholdingCents: 1440000 }} />);

  await screen.findByLabelText('Acréscimo tributável no ano (R$)');
  fill('Acréscimo tributável no ano (R$)', '1000');
  expect(screen.queryByText(/Ganho após previdência/)).toBeNull();
  fill('IR retido adicional (R$)', '200');
  fill('Previdência oficial dedutível adicional (R$)', '0');
  expect(screen.getByText(/Ganho após previdência/).textContent).toContain('725,00');
});

it('mostra previsão e mudança sem precisar abrir ferramentas', () => {
  const prior = ['09', '10', '11'].map(m => ({
    ...sheet, reference: '2026-' + m, items: [
      { code: '1', description: 'Salário', nature: 'Provento' as const, cents: sheet.gross, quantity: null },
      { code: '2', description: 'Imposto', nature: 'Desconto' as const, cents: sheet.discounts, quantity: null },
    ],
  }));
  const current = { ...sheet, items: [...prior[0]!.items, ...sheet.items], net: 710000 as Centavos, discounts: 290000 as Centavos };
  render(<PayTools sheet={current} history={<HistoryInsights current={current} prior={prior} />} />);
  expect(screen.getByText(/Líquido previsto/).parentElement?.textContent).toContain('7.200,00');
  expect(screen.getByText(/Novo desconto/).parentElement?.textContent).toContain('-R$');
  expect(screen.getByRole('button', { name: 'Simular reajuste e extras' }).getAttribute('aria-expanded')).toBe('false');
});

it('adianta apenas o resumo e conserva a simulação ao consultar as parcelas', () => {
  render(<PayTools sheet={sheet} />);
  expect(screen.queryByLabelText('Base do reajuste (R$)')).toBeNull();
  expect(screen.queryByLabelText('Outra parcela já descontada (R$)')).toBeNull();
  fireEvent.click(screen.getByText('Simular reajuste e extras'));
  fill('Base do reajuste (R$)', '1500');
  fireEvent.click(screen.getByText('Calendário de parcelas'));
  fireEvent.click(screen.getByText('Simular reajuste e extras'));
  expect(screen.getByLabelText('Base do reajuste (R$)')).toHaveValue('1500');
});

it('consulta meses pelo teclado e toque sem confundir ausência com líquido zero', () => {
  const prior = [{ ...sheet, reference: '2026-11', net: 0 as Centavos, discounts: sheet.gross }];
  render(<HistoryInsights current={sheet} prior={prior} />);
  expect(screen.getByText(/2 de 3 folhas/)).toBeTruthy();
  const caption = screen.getByText(/Líquido na folha/).parentElement;
  fireEvent.focus(screen.getByRole('button', { name: /Consultar 10\/2026/ }));
  expect(caption?.textContent).toContain('sem folha');
  fireEvent.click(screen.getByRole('button', { name: /Consultar 11\/2026/ }));
  expect(caption?.textContent).toMatch(/11\/2026 · R\$\s*0,00/);
  fill('Histórico da mesma fonte', '3');
  expect(screen.getByText(/Líquido na folha/).parentElement?.textContent).toContain('12/2026');
});
