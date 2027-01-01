import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent, within } from '@testing-library/react';
import TaxPlanningPanel from './TaxPlanningPanel';
import type { AnnualInput } from './tax/taxEngine';

// Valores fictícios.
const base: AnnualInput = {
  calendarYear: 2026,
  taxableIncomeCents: 12_000_000,
  withholdingCents: 1_500_000,
  officialPensionCents: 1_000_000,
  contributesToOfficialPension: true,
  healthCents: 600_000,
  dependents: 1,
};

describe('TaxPlanningPanel', () => {
  it('mostra modalidade e PGBL com fundamento legal e o lembrete de 31/12', () => {
    render(<TaxPlanningPanel input={base} asOf={new Date('2026-12-31T23:59:00-03:00')} />);
    expect(screen.getByText(/Usar a declaração/)).toBeInTheDocument();
    expect(screen.getAllByText(/em PGBL até 31\/12/).length).toBeGreaterThan(0);
    expect(screen.getByText('Antes de 31/12:')).toBeInTheDocument();
    expect(screen.getByText(/não é o prazo de processamento da instituição/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Lei 9\.532\/1997/ })).toHaveAttribute('href', expect.stringContaining('planalto.gov.br'));
    expect(screen.getByText(/Não substitui a orientação de um contador/)).toBeInTheDocument();
  });

  it('mantém a comparação histórica, mas retira o lembrete quando vira o ano em Brasília', () => {
    const view = render(<TaxPlanningPanel input={base} asOf={new Date('2027-01-01T02:59:00Z')} />);
    expect(screen.getByText('Antes de 31/12:')).toBeInTheDocument();
    view.rerender(<TaxPlanningPanel input={base} asOf={new Date('2027-01-01T03:00:00Z')} />);
    expect(screen.queryByText('Antes de 31/12:')).not.toBeInTheDocument();
    expect(screen.queryByText(/em PGBL até 31\/12/)).not.toBeInTheDocument();
    expect(screen.getByText('Cenário histórico')).toBeInTheDocument();
    expect(screen.getByText('Quanto teria mudado no IR?')).toBeInTheDocument();
    expect(screen.getByText(/um pagamento de agora não entra neste ajuste/)).toBeInTheDocument();
    expect(screen.getAllByText('Imposto a menos').length).toBeGreaterThan(0);
  });

  it('PGBL sem previdência oficial pede o dado', () => {
    render(<TaxPlanningPanel input={{ ...base, officialPensionCents: 0, contributesToOfficialPension: false }} asOf={new Date('2026-12-31T23:59:00-03:00')} />);
    const item = screen.getByText('Aporte em PGBL').closest('li') as HTMLElement;
    expect(within(item).getByText('Falta dado')).toBeInTheDocument();
  });

  it('compara incluir uma pessoa como dependente ou declarar separado', () => {
    render(<TaxPlanningPanel input={base} />);
    const details = screen.getByText(/Comparar: incluir uma pessoa/).closest('details') as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    const confirmPerson = screen.getByLabelText(/Conferi a elegibilidade/);
    expect(confirmPerson).toBeDisabled();
    expect(screen.queryByText(/Declarar Pessoa comparada como dependente/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Quem (só para identificar aqui)'), { target: { value: 'Pessoa B' } });
    fireEvent.change(screen.getByLabelText('Rendimentos tributáveis da pessoa no ano'), { target: { value: '60.000,00' } });
    expect(screen.queryByText('Pessoa B: declarar separado')).not.toBeInTheDocument();
    expect(confirmPerson).toBeDisabled();
    const other = screen.getByLabelText(/Outros rendimentos da pessoa/);
    fireEvent.change(other, { target: { value: '0' } });
    fireEvent.click(confirmPerson);
    expect(screen.getByText('Pessoa B: declarar separado')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Rendimentos tributáveis da pessoa no ano'), { target: { value: '0' } });
    expect(confirmPerson).not.toBeChecked();
    expect(screen.getByText(/Mesmo sem faturamento do MEI/)).toBeInTheDocument();
    expect(screen.queryByText('Declarar Pessoa B como dependente')).not.toBeInTheDocument();
    expect(screen.queryByText('Pessoa B: declarar separado')).not.toBeInTheDocument();
    fireEvent.click(confirmPerson);
    expect(screen.getByText('Declarar Pessoa B como dependente')).toBeInTheDocument();
    fireEvent.change(other, { target: { value: '480.000,01' } });
    expect(confirmPerson).not.toBeChecked();
    fireEvent.click(confirmPerson);
    expect(screen.getByText('Comparação de dependente indisponível')).toBeInTheDocument();
  });

  it('valor inválido na comparação avisa', () => {
    render(<TaxPlanningPanel input={base} />);
    const details = screen.getByText(/Comparar: incluir uma pessoa/).closest('details') as HTMLDetailsElement;
    details.open = true;
    fireEvent(details, new Event('toggle'));
    fireEvent.change(screen.getByLabelText('Imposto retido da pessoa'), { target: { value: 'abc' } });
    expect(screen.getByRole('alert')).toHaveTextContent('Imposto retido da pessoa');
  });
});

it('não permite comparar uma dedução de INSS sem renda tributável do dependente', () => {
  render(<TaxPlanningPanel input={base} />);
  const details = screen.getByText(/Comparar: incluir uma pessoa/).closest('details') as HTMLDetailsElement;
  details.open = true;
  fireEvent(details, new Event('toggle'));
  fireEvent.change(screen.getByLabelText('Rendimentos tributáveis da pessoa no ano'), { target: { value: '0' } });
  fireEvent.change(screen.getByLabelText(/Outros rendimentos da pessoa/), { target: { value: '150,00' } });
  const inss = screen.getByLabelText('Previdência oficial da pessoa (INSS)');
  fireEvent.change(inss, { target: { value: '81,05' } });
  expect(screen.getByRole('alert')).toHaveTextContent('o INSS dela não reduz seu imposto');
  expect(screen.getByLabelText(/Conferi a elegibilidade/)).toBeDisabled();
  fireEvent.change(inss, { target: { value: '' } });
  expect(screen.getByLabelText(/Conferi a elegibilidade/)).toBeEnabled();
});
