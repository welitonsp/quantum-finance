import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import AnnualEarningsCompositionPanel from './AnnualEarningsCompositionPanel';
import AnnualPayrollReportPanel from './AnnualPayrollReportPanel';
import { emptyEarningClassification, type EarningClassification } from './annualEarningsComposition';
import type { AnnualPayroll } from './parseRhnetAnnual';

afterEach(() => cleanup());

const cents = (n: number) => n as Centavos;
const empty = { gross: cents(0), discounts: cents(0), net: cents(0), payment: null };
const payroll: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Vencimento fictício', nature: 'Provento', months: [cents(500000), cents(500000)], total: cents(1000000) },
    { code: '900002', description: 'Serviço extra fictício', nature: 'Provento', months: [null, cents(20000)], total: cents(20000) },
    { code: '900003', description: '13º salário fictício', nature: 'Provento', months: [null, cents(250000)], total: cents(250000) },
    { code: '900004', description: 'Lançamento sem nome conhecido', nature: 'Provento', months: [cents(1000), null], total: cents(1000) },
    { code: '900005', description: 'Desconto fictício', nature: 'Desconto', months: [cents(90000), cents(90000)], total: cents(180000) },
  ],
  months: [{ ...empty, gross: cents(501000) }, { ...empty, gross: cents(770000) }],
  totals: { gross: cents(1271000), discounts: cents(180000), net: cents(1091000) },
};

function Harness() {
  const [classification, setClassification] = useState<EarningClassification>(emptyEarningClassification);
  return <>
    <AnnualEarningsCompositionPanel payroll={payroll} classification={classification} onClassificationChange={setClassification} />
    <AnnualPayrollReportPanel payroll={payroll} choices={classification.choices} />
  </>;
}

const money = (text: string | null) => text?.replace(/\s/g, ' ');

describe('separação de salário regular, extras e 13º', () => {
  it('sugere pelo nome só quando pedido e leva a classificação ao relatório', () => {
    render(<Harness />);
    const composition = screen.getByRole('region', { name: 'Composição dos proventos' });
    const report = screen.getByRole('region', { name: 'Relatório de rubricas' });
    expect(within(composition).getByLabelText(/Tipo de provento: 900002/)).toHaveValue('pending');
    expect(within(report).getByText(/classifique os proventos em Composição dos proventos/)).toBeInTheDocument();

    fireEvent.click(within(composition).getByRole('button', { name: 'Sugerir tipos pelo nome' }));
    expect(within(composition).getByText(/3 rubricas receberam um tipo sugerido/)).toBeInTheDocument();
    expect(within(composition).getByLabelText(/Tipo de provento: 900001/)).toHaveValue('regular');
    expect(within(composition).getByLabelText(/Tipo de provento: 900002/)).toHaveValue('extra');
    expect(within(composition).getByLabelText(/Tipo de provento: 900003/)).toHaveValue('decimo');
    expect(within(composition).getByLabelText(/Tipo de provento: 900004/)).toHaveValue('pending');
    expect(within(composition).getAllByText('(sugerido pelo nome)')).toHaveLength(3);

    const monthly = within(composition).getByRole('table', { name: 'Regular, extras e 13º por mês' });
    const feb = within(monthly).getByRole('row', { name: /^Fev/ });
    expect(within(feb).getAllByRole('cell').map(cell => money(cell.textContent))).toEqual(
      ['R$ 5.000,00', 'R$ 200,00', 'R$ 2.500,00', 'R$ 0,00']);

    const byType = within(report).getByLabelText('Proventos do recorte por tipo');
    expect(within(byType).getAllByRole('definition').map(dd => money(dd.textContent))).toEqual(
      ['R$ 10.000,00', 'R$ 200,00', 'R$ 2.500,00', 'R$ 10,00']);

    fireEvent.change(within(report).getByLabelText('Tipo de provento no relatório'), { target: { value: 'decimo' } });
    const rows = within(within(report).getByRole('table')).getAllByRole('row').slice(1);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('900003');
    expect(rows[0]).toHaveTextContent('13º salário');

    fireEvent.change(within(composition).getByLabelText(/Tipo de provento: 900003/), { target: { value: 'extra' } });
    expect(within(composition).getAllByText('(sugerido pelo nome)')).toHaveLength(2);
    expect(within(report).getByRole('status')).toHaveTextContent('Nenhuma rubrica');

    fireEvent.click(within(composition).getByRole('button', { name: 'Limpar classificação' }));
    expect(within(composition).getByLabelText(/Tipo de provento: 900001/)).toHaveValue('pending');
    expect(within(composition).queryByRole('table')).toBeNull();
  });
});
