import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import { emptyTaxClassification, type TaxClassification } from './annualTaxSummary';
import type { AnnualPayroll } from './parseRhnetAnnual';

afterEach(() => cleanup());

const cents = (n: number) => n as Centavos;
const payroll: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Vencimento fictício', nature: 'Provento', months: [cents(600000)], total: cents(600000) },
    { code: '900002', description: '13º salário fictício', nature: 'Provento', months: [cents(50000)], total: cents(50000) },
    { code: '900010', description: 'IRRF fictício', nature: 'Desconto', months: [cents(40000)], total: cents(40000) },
    { code: '900013', description: 'Lançamento sem nome conhecido', nature: 'Desconto', months: [cents(20000)], total: cents(20000) },
  ],
  months: [{ gross: cents(650000), discounts: cents(60000), net: cents(590000), payment: null }],
  totals: { gross: cents(650000), discounts: cents(60000), net: cents(590000) },
};

function Harness() {
  const [classification, setClassification] = useState<TaxClassification>(emptyTaxClassification);
  return <AnnualTaxSummaryPanel payroll={payroll} earnings={{ 0: 'regular', 1: 'decimo' }}
    classification={classification} onClassificationChange={setClassification} />;
}

const values = (label: string) => within(screen.getByLabelText(label)).getAllByRole('definition')
  .map(dd => dd.textContent?.replace(/\s/g, ' '));

describe('painel do resumo para o Imposto de Renda', () => {
  it('separa o 13º, sugere tipos dos descontos só sob pedido e deixa a pessoa trocar', () => {
    render(<Harness />);
    expect(values('Rendimentos do ano')).toEqual(['R$ 6.000,00', 'R$ 500,00']);
    expect(screen.getByText('Descontos a revisar: 2.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir tipos dos descontos pelo nome' }));
    expect(screen.getByText(/1 desconto recebeu um tipo sugerido/)).toBeInTheDocument();
    expect(values('Descontos do ano para o Imposto de Renda')[0]).toBe('R$ 400,00');
    const unknown = screen.getByLabelText(/Tipo de desconto para o IR: 900013/);
    expect(unknown).toHaveValue('pending');
    fireEvent.change(unknown, { target: { value: 'health' } });
    expect(values('Descontos do ano para o Imposto de Renda')[4]).toBe('R$ 200,00');
    expect(screen.queryByText(/Descontos a revisar:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar tipos dos descontos' }));
    expect(screen.getByLabelText(/Tipo de desconto para o IR: 900010/)).toHaveValue('pending');
  });
});
