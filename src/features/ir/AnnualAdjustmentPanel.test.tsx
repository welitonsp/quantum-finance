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

  it('mostra planejamento e guia de preenchimento com os valores da simulação', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '100.000,00');
    type('Imposto retido na fonte (sem o do 13º)', '9.000,00');
    expect(screen.getByRole('heading', { name: 'Planejamento tributário' })).toBeInTheDocument();
    expect(screen.getByText('Guia de preenchimento da declaração, ficha a ficha')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Rendimentos Tributáveis Recebidos de Pessoa Jurídica' })).toHaveTextContent('100.000,00');
  });

  it('IR-002b: proventos de 65+ e 13º geram a parcela isenta com fundamento (vetores A65-01 e A65-04)', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '120.000,00');
    type('13º salário', '10.000,00');
    type('Proventos de aposentadoria, pensão, reserva ou reforma a partir do mês dos 65 anos (sem o 13º)', '120.000,00');
    type('13º desses proventos', '10.000,00');
    type('Meses do ano com direito (0 a 12)', '12');
    expect(screen.getByText(/Parcela isenta de 65 anos:/)).toHaveTextContent('24.751,74');
    expect(screen.getByText(/Parcela isenta de 65 anos:/)).toHaveTextContent('22.847,76');
    expect(screen.getByText(/arts\. 700, IV, e 711/)).toBeInTheDocument();
  });

  it('IR-002b: provento de 65+ maior que os tributáveis ou meses fora de 0–12 avisam e não calculam', () => {
    render(<AnnualAdjustmentPanel />);
    type('Rendimentos tributáveis no ano (sem o 13º)', '50.000,00');
    type('Proventos de aposentadoria, pensão, reserva ou reforma a partir do mês dos 65 anos (sem o 13º)', '60.000,00');
    type('Meses do ano com direito (0 a 12)', '13');
    expect(screen.getByRole('alert')).toHaveTextContent('não pode passar dos rendimentos tributáveis');
    expect(screen.getByRole('alert')).toHaveTextContent('Meses com direito aos 65 anos');
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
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
  monthsToCheck: [],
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
    expect(screen.getByRole('heading', { name: /Ajuste anual 2026 \(declaração de 2027\)/ })).toBeInTheDocument();
    expect(screen.queryByText('Resultado parcial.')).not.toBeInTheDocument();
  });

  it('ficha de ano sem tabela cadastrada avisa e não simula com as regras de 2026', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary({ ...summary(), year: '2025' })!} />);
    expect(screen.getByRole('heading', { name: /Ajuste anual 2025 \(declaração de 2026\)/ })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent(/A ficha é de 2025.*ainda não tem a tabela do Imposto de Renda desse ano/);
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
    expect(screen.queryByText(/Modalidade mais vantajosa/)).not.toBeInTheDocument();
    // Os valores da ficha continuam visíveis para conferência.
    expect(screen.getByLabelText('Rendimentos tributáveis no ano (sem o 13º)')).toHaveValue('72.000,00');
  });

  it('ficha de ano futuro também não usa as regras de 2026', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary({ ...summary(), year: '2031' })!} />);
    expect(screen.getByRole('alert')).toHaveTextContent('A ficha é de 2031');
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('itens da ficha a revisar deixam o resultado parcial e listam o que falta', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(summary({ incomePending: 1n, deductionPending: 1n }))!} />);
    expect(screen.getByText('Imposto devido no ano')).toBeInTheDocument();
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    expect(screen.getByText(/rendimentos da ficha ainda sem classificação/)).toBeInTheDocument();
    expect(screen.getByText(/descontos da ficha ainda a revisar/)).toBeInTheDocument();
  });
});

describe('IRPF · triagem e cobertura da ficha', () => {
  it('usa os demais rendimentos só para a triagem e bloqueia a simulação acima do limite', () => {
    const ficha = summary();
    ficha.income.exempt = 51_600_000n;
    const p = prefillFromPayrollSummary(ficha)!;
    expect(p.input.otherIncomeCents).toBe(51_600_000);
    render(<AnnualAdjustmentPanel prefill={p} />);
    expect(screen.getByText('Imposto devido no ano')).toBeInTheDocument();
    type('13º salário', '12.000,01');
    expect(screen.getByText(/art. 16-A/)).toBeInTheDocument();
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
    expect(screen.queryByText('Planejamento tributário')).not.toBeInTheDocument();
  });

  it('indica lacunas e demais fontes sem liberar estratégias nem o guia', () => {
    const p = prefillFromPayrollSummary({ ...summary(), savedCoverage: { months: 9, sources: 2 } })!;
    render(<AnnualAdjustmentPanel prefill={p} />);
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    expect(screen.getByText(/9 de 12 meses/)).toBeInTheDocument();
    expect(screen.getByText(/demais fontes/)).toBeInTheDocument();
    expect(screen.queryByText('Planejamento tributário')).not.toBeInTheDocument();
    expect(screen.queryByText(/Guia de preenchimento da declaração/)).not.toBeInTheDocument();
  });

  it('explica a falta de classificação mesmo se ainda não há base tributável', () => {
    const ficha = summary({ incomePending: 7_200_000n });
    ficha.income.taxable = 0n;
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(ficha)!} />);
    expect(screen.getByText(/sem classificação/)).toBeInTheDocument();
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('não lança exceção nem zera um total negativo por estorno', () => {
    const ficha = summary();
    ficha.deductions.health = -1n;
    expect(prefillFromPayrollSummary(ficha)).toBeNull();
  });
});

it('transporta só o subtotal identificado do IPASGO, sem expor descrições nem somá-lo à saúde', () => {
  const data = summary();
  data.rows = [
    { index: 1, code: '1', type: 'health', description: 'IPASGO mensal', value: 20000 },
    { index: 2, code: '2', type: 'health', description: 'Ipasgo coparticipação', value: 10000 },
    { index: 3, code: '3', type: 'health', description: 'Plano separado', value: 90000 },
  ] as AnnualTaxSummary['rows'];
  const prefill = prefillFromPayrollSummary(data)!;
  expect(prefill.ipasgoCents).toBe(30000);
  expect(prefill.input.healthCents).toBe(120000);
  expect(JSON.stringify(prefill)).not.toContain('Plano separado');
});

it('impede planejamento definitivo com mês sem liberação no PDF anual', () => {
  const data = prefillFromPayrollSummary({ ...summary(), monthsToCheck: [12] })!;
  render(<AnnualAdjustmentPanel prefill={data} />);
  expect(screen.getByText('Resultado parcial.')).toBeVisible();
  expect(screen.queryByText('Planejamento tributário')).toBeNull();
});
