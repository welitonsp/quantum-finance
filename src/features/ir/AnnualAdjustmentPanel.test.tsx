import { describe, it, expect } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';
import { prefillFromPayrollSummary } from './tax/fromPayrollSummary';
import type { AnnualTaxSummary } from '../remuneracao/annualTaxSummary';

// Valores fictícios.
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AnnualAdjustmentPanel', () => {
  it('não calcula sem rendimento e não mostra valor definitivo', () => {
    render(<AnnualAdjustmentPanel />);
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('compara modalidades e mostra o saldo a pagar (vetor A26-03)', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '100.000,00');
    type('Imposto retido na fonte (sem o do 13º)', '9.000,00');
    type('Previdência oficial', '11.000,00');
    type('Dependentes', '1');
    expect(screen.getByText('simplificada', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('Imposto a pagar estimado').nextSibling).toHaveTextContent('2.744,34');
  });

  it('mostra restituição quando a completa vence (vetor A26-04)', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '100.000,00');
    type('Imposto retido na fonte (sem o do 13º)', '12.000,00');
    type('Previdência oficial', '14.000,00');
    type('Dependentes', '2');
    expect(screen.getByText('completa', { selector: 'strong' })).toBeInTheDocument();
    expect(screen.getByText('Restituição estimada').nextSibling).toHaveTextContent('505,95');
  });

  it('valor inválido avisa e não calcula', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '100,000.00x');
    expect(screen.getByRole('alert')).toHaveTextContent('Rendimentos tributáveis');
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('um campo de instrução por pessoa e memória de cálculo com fonte oficial', () => {
    render(<AnnualAdjustmentPanel />);
    type('Dependentes', '2');
    expect(screen.getByLabelText('Dependente 2')).toBeInTheDocument();
    type('Rendimentos tributáveis no ano (sem o 13º)', '72.000,00');
    fireEvent.click(screen.getByRole('button', { name: /Memória de cálculo/ }));
    expect(screen.getByText('Redução da Lei 15.270/2025')).toBeInTheDocument();
    const links = screen.getAllByRole('link');
    expect(links.length).toBeGreaterThan(0);
    for (const a of links) expect(a.getAttribute('href')).toMatch(/^https:\/\/www\.(planalto\.gov\.br|gov\.br)\//);
  });
});

const summary = (over: Partial<Record<string, bigint>> = {}): AnnualTaxSummary => ({
  year: '2026',
  earnings: { withoutDecimo: 7_200_000n, decimo: 600_000n, unclassified: 0n },
  income: { taxable: 7_200_000n, exempt: 0n, pending: over.incomePending ?? 0n },
  incomeRows: [],
  pendingIncome: 0,
  deductions: {
    withheld: 300_000n, withheldDecimo: 50_000n, officialPension: 0n, privatePension: 0n,
    health: 120_000n, alimony: 0n, other: 99_999n, pending: over.deductionPending ?? 0n,
  },
  rows: [],
  pendingDeductions: 0,
}) as AnnualTaxSummary;

describe('prefillFromPayrollSummary', () => {
  it('leva tributáveis, retido, saúde e 13º à parte; ignora outros descontos', () => {
    const p = prefillFromPayrollSummary(summary());
    expect(p?.input).toMatchObject({
      calendarYear: 2026, taxableIncomeCents: 7_200_000, withholdingCents: 300_000, healthCents: 120_000,
      exclusive: { decimoCents: 600_000, decimoWithholdingCents: 50_000 },
    });
    expect(p?.missingData).toEqual([]);
  });

  it('itens a revisar viram dado faltante', () => {
    const p = prefillFromPayrollSummary(summary({ incomePending: 1n, deductionPending: 1n }));
    expect(p?.missingData).toHaveLength(2);
  });

  it('painel preenchido pela ficha avisa a origem e mostra o resultado', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(summary())!} />);
    expect(screen.getByText(/preenchidos pela ficha anual/)).toBeInTheDocument();
    expect(screen.getByText('Imposto devido no ano')).toBeInTheDocument();
    expect(screen.getByText(/tributação exclusiva/)).toBeInTheDocument();
  });
});
