import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import PaymentScenario from './PaymentScenario';
import type { AnnualInput } from './tax/taxEngine';

const base = { calendarYear: 2026, taxableIncomeCents: 12_000_000, withholdingCents: 0, officialPensionCents: 2_000_000, contributesToOfficialPension: true };
function simulate(kind: string, overrides: Partial<AnnualInput> = {}, value = '1.000,00', person = '0') {
  const input = Object.freeze({ ...base, ...overrides });
  render(<PaymentScenario input={input} box="" />);
  fireEvent.click(screen.getByText(/Se eu pagar/));
  fireEvent.change(screen.getByLabelText('Tipo de pagamento'), { target: { value: kind } });
  if (kind === 'education') fireEvent.change(screen.getByLabelText('Quem estuda?'), { target: { value: person } });
  fireEvent.change(screen.getByLabelText(/Valor adicional/), { target: { value } });
}

describe('Pagamento adicional', () => {
  it('distingue custo e imposto', () => {
    simulate('health');
    expect(screen.getByText(/Redução estimada/)).toHaveTextContent('275,00');
    expect(screen.getByText(/Custo após/)).toHaveTextContent('725,00');
  });
  it('não inventa ganho na simplificada', () => {
    simulate('health', { officialPensionCents: 0 });
    expect(screen.getByText(/não reduz/)).toBeInTheDocument();
  });
  it('compara os melhores modelos ao cruzar o desconto simplificado', () => {
    simulate('health', { officialPensionCents: 1_700_000 });
    expect(screen.getByText(/Redução estimada/)).toHaveTextContent('99,00');
  });
  it('respeita o teto por dependente sem modificar o ajuste', () => {
    simulate('education', { dependents: 1, educationByPersonCents: Object.freeze([0, 350_000]) }, '500', '1');
    expect(screen.getByText(/Dedução adicional/)).toHaveTextContent('61,50');
    expect(screen.getByText(/O limite/)).toHaveTextContent('438,50');
  });
  it('escola já no teto', () => {
    simulate('education', { educationByPersonCents: [400_000] });
    expect(screen.getByText(/não reduz/)).toBeInTheDocument();
  });
  it('PGBL só até o espaço livre e sem promessa de ganho líquido', () => {
    simulate('pgbl', { privatePensionCents: 1_400_000 });
    expect(screen.getByText(/Redução estimada/)).toHaveTextContent('110,00');
    expect(screen.getByText(/diferimento/)).toBeInTheDocument();
    expect(screen.queryByText(/Custo após/)).toBeNull();
  });
  it('bloqueia se faltam dados', () => {
    simulate('pgbl', { officialPensionCents: 0, contributesToOfficialPension: false });
    expect(screen.getByText(/indisponível/)).toBeInTheDocument();
  });
  it('rejeita valor negativo', () => {
    simulate('health', {}, '-10');
    expect(screen.queryByText(/Redução estimada/)).toBeNull();
  });
});
