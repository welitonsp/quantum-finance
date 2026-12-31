import { ScenarioSink } from '../intelligence/scenario';
import { expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { toCentavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { ownership, retirement, taggedFlow } from './lifeCalculations';
import LifePlan from './LifePlan';
import { Provisions } from './Prevention';

it('separa amortização, perda de valor e custo por quilômetro', () => {
  expect(ownership(200000,60000,360000,300000,240000,50000,1200000,1000))
    .toEqual({ cash: 335000, cost: 285000, perKm: 285 });
  expect(ownership(0,0,0,0,0,1,0,0)).toBeNull();
  expect(ownership(0,0,1,0,0,0,0,0)?.perKm).toBeNull();
});
it('simula retiradas em reais de hoje com e sem rendimento', () => {
  expect(retirement(500000,400000,1200000,10,20,0)).toEqual({ gap: 100000, capital: 24000000, deposit: 190000 });
  expect(retirement(500000,400000,1200000,10,20,3).deposit).toBeLessThan(190000);
  expect(retirement(500000,500000,0,10,20,3).deposit).toBe(0);
  expect(retirement(100,0,24000,10,20,0).deposit).toBe(0);
});
it('usa etiquetas explícitas, sem misturar MEI e benefício', () => {
  const tx: Transaction = { id: 't', description: 'Serviço', category: 'Outros', type: 'entrada',
    date: '2026-12-05', tags: ['mei'], value_cents: toCentavos(100) };
  expect(taggedFlow([tx, { ...tx, type: 'saida', value_cents: toCentavos(30) },
    { ...tx, tags: ['benefício'] }, { ...tx, tags: ['mei','beneficio'] }, { ...tx, isDeleted: true },
    { ...tx, date: '2026-12-31' }, { ...tx, type: 'transferencia' }, { ...tx, paidInvoiceMonth: '2026-12', type: 'saida' }],
  '2026-12','2026-12-30')).toEqual({ income: 10000, costs: 3000, benefits: 10000, ambiguous: 1 });
});
it('atualiza a simulação ao selecionar e desmarcar a meta', () => {
  render(<Provisions goals={[{ id: '1', name: 'IPVA', deadline: '2020-01-01', currentCents: toCentavos(0), targetCents: toCentavos(100) }]} available={15000} />);
  fireEvent.click(screen.getByText('Simular provisões mensais'));
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText(/50,00/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText(/150,00/)).toBeInTheDocument();
});
it('apaga o resultado anterior quando um campo muda', () => {
  const publish = vi.fn();
  render(<ScenarioSink.Provider value={publish}><LifePlan assets={[]} transactions={[]} complete available={null} essential={undefined} navigate={vi.fn()} /></ScenarioSink.Provider>);
  fireEvent.click(screen.getByText('Veículos e imóveis'));
  const cost = screen.getByLabelText(/Combustível/);
  fireEvent.change(cost, { target: { value: '600,00' } });
  fireEvent.change(screen.getByLabelText(/IPVA anual/), { target: { value: '1200' } });
  fireEvent.click(screen.getByText('Calcular custo'));
  expect(screen.getByText(/Desembolso mensal/)).toHaveTextContent('700,00');
  expect(publish).toHaveBeenLastCalledWith({ label:'Veículo',monthly:70000 });
  fireEvent.change(cost, { target: { value: '650' } });
  expect(publish).toHaveBeenLastCalledWith(null);
  expect(screen.queryByText(/Desembolso mensal/)).toBeNull();
});
it('compara cobertura com reposição sem somar franquia ao prêmio', () => {
  render(<LifePlan assets={[]} transactions={[]} complete available={null} essential={undefined} navigate={vi.fn()} />);
  fireEvent.click(screen.getByText('Seguros'));
  for (const [name, value] of Object.entries({
    'Bem segurado': 'Casa', 'Fim da vigência': '2030-01-01', 'Prêmio anual': '1200',
    'Franquia': '500', 'Limite da cobertura': '50000', 'Valor de reposição': '60000',
  })) fireEvent.change(screen.getByLabelText(new RegExp(name)), { target: { value } });
  fireEvent.click(screen.getByText('Comparar cobertura'));
  expect(screen.getByText(/Reserva mensal de/)).toHaveTextContent('100,00');
  expect(screen.getByText(/Limite abaixo/)).toHaveTextContent('10.000,00');
});
it('ignora o crédito e o débito transitórios do Pix no cartão e conta só a compra', () => {
  const tx: Transaction = { id: 'a', date: '2026-12-01', description: 'CRÉDITO LIBERADO PIX',
    type: 'entrada', source: 'ofx', value_cents: toCentavos(100), category: 'Serviços', tags: ['mei'] };
  expect(taggedFlow([tx, { ...tx, id: 'b', tags: ['benefício'] },
    { ...tx, id: 'c', type: 'saida', description: 'PIX CARTAO' },
    { ...tx, id: 'd', type: 'saida', cardId: 'card', description: 'Compra' }],
    '2026-12', '2026-12-31')).toEqual({ income: 0, costs: 10000, benefits: 0, ambiguous: 0 });
});
it('abre só o cenário escolhido, preserva o rascunho e devolve o foco', async () => {
  render(<LifePlan assets={[]} transactions={[]} complete available={null} essential={undefined} navigate={vi.fn()} />);
  const open = screen.getByRole('button', { name: /Projetar renda/ });
  fireEvent.click(open);
  const desired = screen.getByRole('textbox', { name: /Renda mensal desejada/ });
  fireEvent.change(desired, { target: { value: '5000' } });
  fireEvent.blur(desired);
  expect(screen.queryByRole('button', { name: /Calcular custo/ })).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: /Todas as opções/ }));
  await vi.waitFor(() => expect(open).toHaveFocus());
  fireEvent.click(open);
  expect(screen.getByRole('textbox', { name: /Renda mensal desejada/ })).toHaveValue('5.000,00');
});
