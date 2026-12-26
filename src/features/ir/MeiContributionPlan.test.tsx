import { fireEvent, render, screen } from '@testing-library/react';
import { expect, it } from 'vitest';
import MeiContributionPlan from './MeiContributionPlan';

function open(year: 2026 | 2027) {
  render(<MeiContributionPlan year={year} />);
  fireEvent.click(screen.getByText('Planejar INSS de dependente MEI'));
  return {
    start: screen.getByLabelText('Competência inicial do MEI') as HTMLSelectElement,
    end: screen.getByLabelText('Competência final do MEI') as HTMLSelectElement,
    total: screen.getByText('INSS previsto').parentElement,
  };
}

it.each([[2026, '972,60'], [2027, '1.045,80']] as const)('projeta 12 competências de %i', (year, expected) => {
  const { total } = open(year);
  expect(total).toHaveTextContent(expected);
});

it('separa dezembro de janeiro sem incluir os demais tributos do DAS', () => {
  const { start, end, total } = open(2026);
  fireEvent.change(start, { target: { value: '11' } });
  expect(start.selectedOptions[0]?.text).toBe('12/2026');
  expect(total).toHaveTextContent('81,05');
  fireEvent.change(end, { target: { value: '12' } });
  expect(end.selectedOptions[0]?.text).toBe('01/2027');
  expect(screen.getByText(/2026 · 1 ×/)).toHaveTextContent('81,05');
  expect(screen.getByText(/2027 · 1 ×/)).toHaveTextContent('87,15');
  expect(total).toHaveTextContent('168,20');
  fireEvent.change(start, { target: { value: '12' } });
  expect(total).toHaveTextContent('87,15');
  expect(screen.queryByText(/2026 ·/)).toBeNull();
});

it('evita intervalo invertido e admite uma única competência', () => {
  const { start, end, total } = open(2026);
  fireEvent.change(start, { target: { value: '23' } });
  expect(end.value).toBe('23');
  expect(end.options[22]?.disabled).toBe(true);
  expect(total).toHaveTextContent('87,15');
});
