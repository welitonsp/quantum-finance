import { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import {
  emptyIncomeTaxClassification, emptyTaxClassification, type IncomeTaxClassification, type TaxClassification,
} from './annualTaxSummary';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { prefillFromPayrollSummary } from '../ir/tax/fromPayrollSummary';
import { clearPayrollPrefill, offerPayrollPrefill, peekPayrollPrefill } from '../ir/tax/payrollHandoff';

afterEach(() => cleanup());

const cents = (n: number) => n as Centavos;
const payroll: AnnualPayroll = {
  year: '2031',
  rubrics: [
    { code: '900001', description: 'Vencimento fictício', nature: 'Provento', months: [cents(600000)], total: cents(600000) },
    { code: '900002', description: '13º salário fictício', nature: 'Provento', months: [cents(50000)], total: cents(50000) },
    { code: '900003', description: 'Diária fictícia', nature: 'Provento', months: [cents(30000)], total: cents(30000) },
    { code: '900004', description: 'Verba sem nome conhecido', nature: 'Provento', months: [cents(10000)], total: cents(10000) },
    { code: '900010', description: 'IRRF fictício', nature: 'Desconto', months: [cents(40000)], total: cents(40000) },
    { code: '900013', description: 'Lançamento sem nome conhecido', nature: 'Desconto', months: [cents(20000)], total: cents(20000) },
  ],
  months: [{ gross: cents(690000), discounts: cents(60000), net: cents(630000), payment: null }],
  totals: { gross: cents(690000), discounts: cents(60000), net: cents(630000) },
};

function Harness() {
  const [classification, setClassification] = useState<TaxClassification>(emptyTaxClassification);
  const [income, setIncome] = useState<IncomeTaxClassification>(emptyIncomeTaxClassification);
  return <AnnualTaxSummaryPanel payroll={payroll} earnings={{ 0: 'regular', 1: 'decimo' }}
    classification={classification} onClassificationChange={setClassification}
    income={income} onIncomeChange={setIncome} />;
}

const values = (label: string) => within(screen.getByLabelText(label)).getAllByRole('definition')
  .map(dd => dd.textContent?.replace(/\s/g, ' '));

describe('painel do resumo para o Imposto de Renda', () => {
  it('separa o 13º, sugere tipos dos descontos só sob pedido e deixa a pessoa trocar', () => {
    render(<Harness />);
    expect(values('Rendimentos do ano')).toEqual(['R$ 6.400,00', 'R$ 0,00', 'R$ 0,00', 'R$ 6.400,00', 'R$ 500,00']);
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
  it('IR-007b: moléstia grave é guiada, recusa a ativa e marca só o provento escolhido', () => {
    render(<Harness />);
    fireEvent.click(screen.getByText('Isenção por moléstia grave (guiada)'));
    fireEvent.click(screen.getByLabelText('Remuneração da ativa'));
    expect(screen.getByRole('alert')).toHaveTextContent('Remuneração da ativa não tem essa isenção');
    expect(screen.queryByRole('button', { name: 'Marcar como isentos' })).toBeNull();
    fireEvent.click(screen.getByLabelText('Reforma (militar)'));
    fireEvent.click(within(screen.getByRole('group', { name: /laudo pericial/ })).getByLabelText('Sim'));
    fireEvent.click(within(screen.getByRole('group', { name: /laudo estava válido/ })).getByLabelText('Sim'));
    expect(screen.getByText(/art\. 6º, XIV/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: /900001/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Marcar como isentos' }));
    expect(screen.getByLabelText(/Tributação do provento: 900001/)).toHaveValue('exempt');
    expect(screen.getByLabelText(/Tributação do provento: 900004/)).toHaveValue('pending');
  });

  it('IR-004b: tipo sugerido mostra o fundamento legal com link oficial', () => {
    render(<Harness />);
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir tipos dos descontos pelo nome' }));
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir tributação dos proventos pelo nome' }));
    const withheld = screen.getByRole('link', { name: /Lei 9\.250\/1995, art\. 12, V/ });
    expect(withheld).toHaveAttribute('href', expect.stringMatching(/^https:\/\/www\.planalto\.gov\.br\//));
    expect(screen.getByRole('link', { name: /art\. 6º, II/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /art\. 3º, § 4º/ })).toBeInTheDocument();
  });
  it('separa os isentos só sob pedido, deixa o 13º fora da lista e permite trocar a tributação', () => {
    render(<Harness />);
    expect(screen.getByText('Proventos a revisar: 3.')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Tributação do provento: 900002/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Sugerir tributação dos proventos pelo nome' }));
    expect(screen.getByText(/2 proventos receberam uma tributação sugerida/)).toBeInTheDocument();
    expect(values('Rendimentos do ano')).toEqual(['R$ 6.400,00', 'R$ 6.000,00', 'R$ 300,00', 'R$ 100,00', 'R$ 500,00']);
    const unknown = screen.getByLabelText(/Tributação do provento: 900004/);
    expect(unknown).toHaveValue('pending');
    fireEvent.change(unknown, { target: { value: 'exempt' } });
    expect(values('Rendimentos do ano')[2]).toBe('R$ 400,00');
    expect(screen.queryByText(/Proventos a revisar:/)).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Limpar tributação dos proventos' }));
    expect(screen.getByLabelText(/Tributação do provento: 900003/)).toHaveValue('pending');
  });
  it('leva o resumo à aba Imposto de Renda só quando o destino é oferecido', () => {
    const onOpenInIR = vi.fn();
    const { unmount } = render(<AnnualTaxSummaryPanel payroll={payroll} earnings={{ 0: 'regular', 1: 'decimo' }}
      classification={emptyTaxClassification} onClassificationChange={() => {}}
      income={{ choices: { 0: 'taxable', 2: 'exempt', 3: 'taxable' }, suggested: new Set() }} onIncomeChange={() => {}}
      onOpenInIR={onOpenInIR} />);
    fireEvent.click(screen.getByRole('button', { name: 'Simular o ajuste anual na aba Imposto de Renda' }));
    const prefill = prefillFromPayrollSummary(onOpenInIR.mock.calls[0]![0]);
    expect(prefill?.input).toMatchObject({ calendarYear: 2031, taxableIncomeCents: 610000, exclusive: { decimoCents: 50000 } });
    expect(prefill?.missingData).toHaveLength(2); // proventos sem tipo e descontos a revisar
    unmount();
    render(<Harness />);
    expect(screen.queryByRole('button', { name: 'Simular o ajuste anual na aba Imposto de Renda' })).toBeNull();
  });
  it('a passagem à aba Imposto de Renda fica só em memória e presa ao titular', () => {
    const prefill = { input: { calendarYear: 2026, taxableIncomeCents: 1, withholdingCents: 0 }, missingData: [] };
    offerPayrollPrefill('uid-a', prefill);
    expect(peekPayrollPrefill('uid-b')).toBeUndefined();
    expect(peekPayrollPrefill('uid-a')).toBe(prefill);
    clearPayrollPrefill();
    expect(peekPayrollPrefill('uid-a')).toBeUndefined();
  });
});
