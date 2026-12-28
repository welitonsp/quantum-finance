import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import TaxNextSteps from './TaxNextSteps';
import { computeAnnualAdjustment } from './tax/taxEngine';

const result = computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 12000000, withholdingCents: 0 });
const asOf = new Date('2027-01-01T02:59:59Z');

it('aguarda confirmação, retira a orientação quando mudam os valores e respeita a virada em Brasília', () => {
  const props = { year: 2026, hasRules: true, pending: false, result, asOf };
  const { rerender } = render(<TaxNextSteps {...props} />);
  expect(screen.queryByText(/Considere reservar/)).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText(/Considere reservar/)).toBeInTheDocument();
  rerender(<TaxNextSteps {...props} asOf={new Date('2027-01-01T03:00:00Z')} />);
  expect(screen.queryByText(/Considere reservar/)).not.toBeInTheDocument();
  expect(screen.getByText(/Ano encerrado/)).toBeInTheDocument();
  rerender(<TaxNextSteps {...props} result={{ ...result }} />);
  expect(screen.queryByText(/Considere reservar/)).not.toBeInTheDocument();
});

it('mostra o que conferir com dados incompletos, sem oferecer decisão financeira', () => {
  render(<TaxNextSteps year={2026} hasRules pending result={result} missingCount={1} detailsId="pendencias" asOf={asOf} />);
  expect(screen.getByRole('link', { name: 'Ver dados a conferir' })).toHaveAttribute('href', '#pendencias');
  expect(screen.getByText(/informes de todas as fontes/)).toBeInTheDocument();
  expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  expect(screen.queryByText(/Considere reservar/)).not.toBeInTheDocument();
});

it('retira a orientação financeira quando há devolução ou despesa a revisar', () => {
  const props = { year: 2026, hasRules: true, pending: false, result, asOf };
  const { rerender } = render(<TaxNextSteps {...props} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.getByText(/Considere reservar/)).toBeInTheDocument();
  rerender(<TaxNextSteps {...props} expensePending={1} expenseReviewId="despesas" />);
  expect(screen.queryByText(/Considere reservar/)).not.toBeInTheDocument();
  expect(screen.getByRole('link', { name: 'Revisar despesas' })).toHaveAttribute('href', '#despesas');
});

it('mostra cenário PGBL somente com elegibilidade, benefício e ano corrente', () => {
  const input = {
    calendarYear: 2026, taxableIncomeCents: 12000000, withholdingCents: 0,
    officialPensionCents: 1200000, contributesToOfficialPension: true,
  };
  const estimate = computeAnnualAdjustment(input);
  const props = { year: 2026, hasRules: true, pending: false, result: estimate, asOf };
  const view = render(<TaxNextSteps {...props} input={{ ...input, contributesToOfficialPension: false }} />);
  fireEvent.click(screen.getByRole('checkbox'));
  expect(screen.queryByText(/já planeja aportar/)).not.toBeInTheDocument();
  view.rerender(<TaxNextSteps {...props} input={input} />);
  expect(screen.getByText(/já planeja aportar/)).toBeInTheDocument();
  view.rerender(<TaxNextSteps {...props} input={input} asOf={new Date('2027-01-01T03:00:00Z')} />);
  expect(screen.queryByText(/já planeja aportar/)).not.toBeInTheDocument();
});
