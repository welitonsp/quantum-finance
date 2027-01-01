import { annualMemory } from './tax/annualMemory';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { toCentavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { lastTaxSimulation } from './tax/taxChat';
import { computeAnnualAdjustment } from './tax/taxEngine';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';
import { prefillFromPayrollSummary } from './tax/fromPayrollSummary';
import type { AnnualTaxSummary } from '../remuneracao/annualTaxSummary';

// Valores fictícios.
const type = (label: string, value: string) =>
  fireEvent.change(screen.getByLabelText(label), { target: { value } });

describe('AnnualAdjustmentPanel', () => {
  it('orienta o início sem exibir saldo fictício e dá acesso ao resumo após preencher', () => {
    render(<AnnualAdjustmentPanel />);
    expect(screen.getByRole('heading', { name: 'Vou pagar ou receber?' })).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Voltar ao resumo' })).not.toBeInTheDocument();
    type('Rendimentos tributáveis no ano (sem o 13º)', '72.000,00');
    expect(screen.queryByText('Vou pagar ou receber?')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar ao resumo' }));
    expect(document.activeElement).toContainElement(screen.getByText('Imposto devido no ano'));
  });

  it('reinicia os dados e a confirmação do consultor ao trocar de titular', () => {
    const label = 'Rendimentos tributáveis no ano (sem o 13º)';
    const confirmation = 'Conferi os dados do ano e os comprovantes.';
    const { rerender } = render(<AnnualAdjustmentPanel uid="titular-teste-a" />);
    type(label, '120.000,00');
    fireEvent.click(screen.getByLabelText(confirmation));
    expect(screen.getByLabelText(confirmation)).toBeChecked();
    rerender(<AnnualAdjustmentPanel uid="titular-teste-b" />);
    expect(screen.getByLabelText(label)).toHaveValue('');
    expect(screen.queryByLabelText(confirmation)).not.toBeInTheDocument();
    type(label, '120.000,00');
    expect(screen.getByLabelText(confirmation)).not.toBeChecked();
  });

  it('não calcula sem rendimento e não mostra valor definitivo', () => {
    render(<AnnualAdjustmentPanel />);
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('HT08 · mostra a pendência e o mínimo mesmo sem rendimentos tributáveis comuns', () => {
    render(<AnnualAdjustmentPanel />);
    const other = 'Outros rendimentos isentos ou exclusivos (sem o 13º e sem valores já informados)';
    type(other, '100.000,00');
    type('Retenção de 10% sobre dividendos', '10.000,00');
    expect(screen.getByText(/Ela não entrou no saldo/)).toBeInTheDocument();
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    expect(screen.queryByText('Restituição estimada')).not.toBeInTheDocument();
    type(other, '900.000,00');
    expect(screen.getByText(/Total para triagem antes das exclusões/)).toHaveTextContent('900.000,00');
    expect(screen.getByText(/art. 16-A/)).toBeInTheDocument();
    expect(screen.getByText(/entre 2026 e 2028 conforme o ato de aprovação/)).toBeInTheDocument();
    expect(screen.getByText(/Não repita o imposto do 13º/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Consultar a Lei 15.270/2025' })).toHaveAttribute(
      'href', 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm');
    fireEvent.click(screen.getByLabelText('Conferi o que fica fora e quero a estimativa'));
    expect(screen.getByText('Imposto a pagar estimado').nextSibling).toHaveTextContent('35.000,00');
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    expect(screen.queryByText('Planejamento tributário')).not.toBeInTheDocument();
  });

  it('HT08 · retenção isolada não antecipa crédito nem confirma o cálculo acima do limite', () => {
    render(<AnnualAdjustmentPanel />);
    const other = 'Outros rendimentos isentos ou exclusivos (sem o 13º e sem valores já informados)';
    const dividend = 'Retenção de 10% sobre dividendos';
    type('Rendimentos tributáveis no ano (sem o 13º)', '120.000,00');
    type('Imposto retido na fonte (sem o do 13º)', '20.000,00');
    type(other, '100.000,00');
    type(dividend, '10.000,00');
    expect(screen.getByText(/Ela não entrou no saldo/)).toBeInTheDocument();
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    expect(screen.getByText('Restituição estimada').nextSibling).toHaveTextContent('2.755,66');

    type(other, '480.000,01');
    expect(screen.getByLabelText(dividend)).toHaveValue('10.000,00');
    expect(screen.getByLabelText('Conferi o que fica fora e quero a estimativa')).not.toBeChecked();
    expect(screen.getByText(/art. 16-A/)).toBeInTheDocument();
    expect(screen.queryByText('Restituição estimada')).not.toBeInTheDocument();
  });

  it('HT08 · permite corrigir exclusões após reduzir a renda e mantém a retenção pendente visível', () => {
    render(<AnnualAdjustmentPanel />);
    const other = 'Outros rendimentos isentos ou exclusivos (sem o 13º e sem valores já informados)';
    const excluded = 'Desses outros rendimentos, quanto a lei deixa fora';
    const dividend = 'Retenção de 10% sobre dividendos';
    type('Rendimentos tributáveis no ano (sem o 13º)', '120.000,00');
    type(other, '780.000,00');
    type(excluded, '300.000,00');
    type(dividend, '10.000,00');
    fireEvent.click(screen.getByLabelText('Conferi o que fica fora e quero a estimativa'));
    expect(screen.getByText(/Ela não entrou no saldo/)).toBeInTheDocument();
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();

    type(other, '200.000,00');
    expect(screen.getByLabelText(excluded)).toBeInTheDocument();
    type(excluded, '0,00');
    expect(screen.getByText(/Ela não entrou no saldo/)).toBeInTheDocument();
    type(dividend, '0,00');
    expect(screen.queryByText(/Ela não entrou no saldo/)).not.toBeInTheDocument();
    expect(screen.getByText('Imposto devido no ano')).toBeInTheDocument();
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
    fireEvent.click(screen.getByText(/Detalhes do resultado/, { selector: 'summary' }));
    fireEvent.click(screen.getByRole('button', { name: /Memória de cálculo/ }));
    expect(screen.getByText('Redução da Lei 15.270/2025')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Baixar ajuste informado (TXT)' })).toBeVisible();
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
  monthsToCheck: [],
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

  it('distingue previdência não identificada de zero confirmado no informe', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(summary({ deductionPending: 25000n }))!} />);
    const pension = screen.getByLabelText('Previdência oficial');
    expect(pension).toHaveAttribute('placeholder', 'A conferir');
    expect(screen.getByText(/Previdência não identificada na folha/)).toBeVisible();
    type('Previdência oficial', '0,00');
    expect(screen.queryByText(/Previdência não identificada na folha/)).toBeNull();
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
  });

  it('painel preenchido pela ficha avisa a origem e mostra o resultado', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(summary())!} />);
    expect(screen.getByText(/preenchidos pela ficha anual/)).toBeInTheDocument();
    expect(screen.getByText('Imposto devido no ano')).toBeInTheDocument();
    expect(screen.getByText(/tributação exclusiva/)).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: /Ajuste anual 2026 \(declaração de 2027\)/ })).toBeInTheDocument();
    expect(screen.queryByText('Resultado parcial.')).not.toBeInTheDocument();
  });

  it('ficha de 2025 usa as regras de 2025, sem a redução de 2026', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary({ ...summary(), year: '2025' })!} />);
    expect(screen.getByRole('heading', { name: /Ajuste anual 2025 \(declaração de 2026\)/ })).toBeInTheDocument();
    // 72.000 − 14.400 = 57.600 × 27,5% − 10.853,78
    expect(screen.getByText('Imposto devido no ano').nextSibling).toHaveTextContent('4.986,22');
    fireEvent.click(screen.getByRole('button', { name: /Memória de cálculo/ }));
    expect(screen.queryByText('Redução da Lei 15.270/2025')).not.toBeInTheDocument();
  });

  it.each([['2024', /não tem a tabela do Imposto de Renda de 2024/], ['2027', /Receita ainda não publicou a tabela do Imposto de Renda de 2027/]])(
    'ficha de %s, sem tabela, avisa e não usa as regras de outro ano', (year, message) => {
      render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary({ ...summary(), year })!} />);
      expect(screen.getByRole('alert')).toHaveTextContent(message);
      expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
      expect(screen.queryByText(/Modalidade mais vantajosa/)).not.toBeInTheDocument();
      // Os valores da ficha continuam visíveis para conferência.
      expect(screen.getByLabelText('Rendimentos tributáveis no ano (sem o 13º)')).toHaveValue('72.000,00');
    });

  it('trocar o ano não leva os valores da ficha de outro ano', () => {
    render(<AnnualAdjustmentPanel prefill={prefillFromPayrollSummary(summary())!} />);
    type('Ano dos rendimentos', '2025');
    expect(screen.getByLabelText('Rendimentos tributáveis no ano (sem o 13º)')).toHaveValue('');
    expect(screen.queryByText(/preenchidos pela ficha anual/)).not.toBeInTheDocument();
    type('Ano dos rendimentos', '2026');
    expect(screen.getByLabelText('Rendimentos tributáveis no ano (sem o 13º)')).toHaveValue('72.000,00');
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
    expect(screen.getByText(/Os meses ausentes não foram projetados/)).toBeVisible();
    expect(screen.queryByText(/^(Restituição estimada|Imposto a pagar estimado|Imposto devido no ano)$/)).toBeNull();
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

describe('Extrato → simulação do IR', () => {
  const clinic: Transaction = { id: 'p', uid: 'u', description: 'Clínica Exemplo', type: 'saida',
    category: 'Outros', date: '2026-01-03', source: 'ofx', value_cents: toCentavos('350,00') };
  const refund: Transaction = { ...clinic, id: 'r', description: 'Reembolso saúde', type: 'entrada',
    date: '2026-02-03', value_cents: toCentavos('150,00') };
  const historyOf = (...transactions: Transaction[]) => ({ transactions, loading: false, error: false, reload: vi.fn() });
  const prepare = () => {
    type('Rendimentos tributáveis no ano (sem o 13º)', '100.000,00');
    type('Previdência oficial', '18.000,00');
    fireEvent.click(screen.getByText(/Conferir saúde e educação/));
  };
  const due = (healthCents = 0, educationByPersonCents = [0]) =>
    computeAnnualAdjustment({ calendarYear: 2026, taxableIncomeCents: 10_000_000,
      officialPensionCents: 1_800_000, withholdingCents: 0, healthCents, educationByPersonCents }).best!.assessedTaxCents;
  const tax = () => lastTaxSimulation('u')?.assessedTaxCents;

  it('não usa a sugestão automaticamente; inclui R$ 200 líquidos só após confirmação e permite retirar', () => {
    const history = historyOf(clinic, refund, clinic);
    const view = render(<AnnualAdjustmentPanel uid="u" history={history} />);
    prepare();
    expect(tax()).toBe(due());
    type('Conferência de Clínica Exemplo em 2026-01-03', 'Titular');
    fireEvent.click(screen.getByRole('checkbox', { name: /Usar na simulação/ }));
    expect(tax()).toBe(due()); // reembolso pendente
    type('Destino de Reembolso saúde em 2026-02-03', 'p');
    expect(tax()).toBe(due()); // o vínculo invalida a confirmação anterior
    fireEvent.click(screen.getByRole('checkbox', { name: /Usar na simulação/ }));
    expect(tax()).toBe(due(20_000));
    expect(screen.getByText(/Na simulação: 1 pagamento/)).toHaveTextContent('200,00');
    expect(screen.queryByText('Guia de preenchimento da declaração, ficha a ficha')).not.toBeInTheDocument();
    expect(screen.getByLabelText('Despesas médicas e plano de saúde')).toHaveValue('');
    view.rerender(<AnnualAdjustmentPanel uid="u" history={{ ...history, error: true }} />);
    expect(tax()).toBe(due());
  });

  it('encontra um pagamento sem sugestão pelo valor e retira-o ao digitar novo total manual', () => {
    const history = historyOf({ ...clinic, description: 'PIX Pessoa Alfa' });
    render(<AnnualAdjustmentPanel uid="u" history={history} />);
    prepare();
    fireEvent.click(screen.getByText('Buscar um pagamento'));
    type('Nome, data ou valor', '350,00');
    fireEvent.click(screen.getByRole('button', { name: 'Revisar como educação' }));
    type('Conferência de PIX Pessoa Alfa em 2026-01-03', 'Titular');
    expect(tax()).toBe(due());
    fireEvent.click(screen.getByRole('checkbox', { name: /Usar na simulação/ }));
    expect(tax()).toBe(due(0, [35_000]));
    type('Titular', '350,00');
    expect(tax()).toBe(due(0, [35_000])); // sem somar novamente ao total recém digitado
    expect(screen.queryByText(/Na simulação: 1 pagamento/)).not.toBeInTheDocument();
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

it('HT05: só considera a exceção do RGPS/RPPS após confirmação explícita', () => {
  render(<AnnualAdjustmentPanel />);
  type('Rendimentos tributáveis no ano (sem o 13º)', '120.000,00');
  type('Previdência complementar', '5.000,00');
  const pending = /Confirme contribuição que atende ao mínimo ou recebimento de aposentadoria ou pensão do RGPS ou RPPS para considerar/;
  expect(screen.getByText(pending)).toBeInTheDocument();
  const condition = screen.getByLabelText(/Condição do titular para deduzir/);
  fireEvent.change(condition, { target: { value: 'benefit' } });
  expect(screen.queryByText(pending)).toBeNull();
  fireEvent.change(condition, { target: { value: 'unknown' } });
  expect(screen.getByText(pending)).toBeInTheDocument();
});

describe('Várias fontes pagadoras', () => {
  const add = () => fireEvent.click(screen.getByRole('button', { name: 'Adicionar outra fonte pagadora' }));
  const main = 'Rendimentos tributáveis no ano (sem o 13º)';
  const extra = 'Rendimentos tributáveis (sem o 13º)';

  it('soma as fontes no ajuste (vetor A26-16), separa no guia e permite remover', () => {
    render(<AnnualAdjustmentPanel />);
    type(main, '48.000,00');
    add();
    expect(screen.getByLabelText('Nome da fonte (opcional)')).toHaveFocus();
    type('Nome da fonte (opcional)', 'Escola Exemplo');
    type(extra, '48.000,00');
    expect(screen.getByText('Imposto a pagar estimado').nextSibling).toHaveTextContent('10.644,34');
    expect(screen.getByText(/Soma das 2 fontes/)).toHaveTextContent('96.000,00');
    const guide = screen.getByRole('region', { name: 'Rendimentos Tributáveis Recebidos de Pessoa Jurídica' });
    expect(guide).toHaveTextContent('Fonte 1: Rendimentos');
    expect(guide).toHaveTextContent('Fonte 2 · Escola Exemplo: Rendimentos');
    fireEvent.click(screen.getByRole('button', { name: 'Remover Fonte 2' }));
    expect(screen.getByText('Imposto a pagar estimado').nextSibling).toHaveTextContent('0,00');
    expect(screen.queryByText(/Soma das/)).not.toBeInTheDocument();
  });

  it('valor inválido em outra fonte diz qual é e não calcula', () => {
    render(<AnnualAdjustmentPanel />);
    type(main, '48.000,00');
    add();
    type(extra, '1x');
    expect(screen.getByRole('alert')).toHaveTextContent('Fonte 2, Rendimentos tributáveis');
    expect(screen.queryByText('Imposto devido no ano')).not.toBeInTheDocument();
  });

  it('ficha com outra fonte salva fica parcial até a pessoa informar a que falta', () => {
    const prefill = prefillFromPayrollSummary({ ...summary(), savedCoverage: { months: 12, sources: 2 } })!;
    render(<AnnualAdjustmentPanel prefill={prefill} />);
    expect(screen.getByText('Resultado parcial.')).toBeInTheDocument();
    add();
    type(extra, '10.000,00');
    expect(screen.queryByText('Resultado parcial.')).not.toBeInTheDocument();
    expect(screen.getByText('Planejamento tributário')).toBeInTheDocument();
  });
});

it('planeja o MEI sem preencher a previdência, alterar o ajuste ou liberar o IR de 2027', () => {
  render(<AnnualAdjustmentPanel />);
  type('Rendimentos tributáveis no ano (sem o 13º)', '120.000,00');
  type('Previdência oficial', '11.000,00');
  const tax = () => screen.getByText('Imposto devido no ano').parentElement?.textContent;
  const before = tax();
  fireEvent.click(screen.getByText('Meu dependente é MEI'));
  type('Último mês do MEI', '23');
  expect(screen.getByText('INSS previsto').parentElement).toHaveTextContent('2.018,40');
  expect(screen.getByLabelText('Previdência oficial')).toHaveValue('11.000,00');
  expect(tax()).toBe(before);
  type('Ano dos rendimentos', '2027');
  fireEvent.click(screen.getByText('Meu dependente é MEI'));
  expect(screen.getByText('INSS previsto').parentElement).toHaveTextContent('1.045,80');
  expect(screen.queryByText('Imposto devido no ano')).toBeNull();
  expect(screen.getByRole('alert')).toHaveTextContent(/tabela do Imposto de Renda de 2027/);
});

it('HT11 · projeta só após conferência e retira o saldo quando muda a hipótese', () => {
  const p = prefillFromPayrollSummary(summary())!;
  p.incompleteYear = true;
  p.forecastHistory = Array.from({ length: 6 }, (_, i) => ({
    month: i + 1, taxableIncomeCents: 800000, regularCents: 800000, withholdingCents: 90000, officialPensionCents: 0,
  }));
  p.input.taxableIncomeCents = 4800000;
  p.input.withholdingCents = 540000;
  render(<AnnualAdjustmentPanel prefill={p} />);
  fireEvent.click(screen.getByText(/Simular até dezembro/));
  type('IR retido previsto por mês', '900,00');
  type('Previdência oficial prevista por mês', '0');
  expect(screen.queryByText(/Restituição no cenário/)).toBeNull();
  fireEvent.click(screen.getByLabelText(/Conferi a ficha e os valores/));
  expect(screen.getByText(/Restituição no cenário/)).toHaveTextContent('155,66');
  expect(screen.queryByText('Restituição estimada')).toBeNull();
  const keep = () => fireEvent.click(screen.getByRole('button', { name: 'Manter cenário para comparar' }));
  keep();
  expect(screen.queryByText('Manter cenário para comparar')).toBeNull();
  type('Salário tributável fixo por mês', '10.000,00');
  expect(screen.queryByText(/Restituição no cenário/)).toBeNull();
  fireEvent.click(screen.getByLabelText(/Conferi a ficha e os valores/));
  expect(screen.getByText(/Imposto a pagar no cenário/)).toHaveTextContent('3.144,34');
  expect(screen.getByText(/Para cobrir esse saldo/)).toHaveTextContent('524,06');
  keep();
  type('IR retido previsto por mês', '1.500,00');
  expect(screen.queryByText('Atual')).toBeNull();
  fireEvent.click(screen.getByLabelText(/Conferi a ficha e os valores/));
  expect(screen.getByText(/Saldos simulados entre/)).toHaveTextContent(/455,66 a restituir.*3.144,34 a pagar/);
  expect(screen.getByText(/Um cenário indica restituição/)).toBeVisible();
  expect(screen.queryByText('Manter cenário para comparar')).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Remover cenário 2' }));
  expect(screen.getByText(/Saldos simulados entre/)).toHaveTextContent(/455,66 a restituir.*155,66 a restituir/);
  expect(screen.queryByText(/Um cenário indica restituição/)).toBeNull();
  type('Rendimentos tributáveis no ano (sem o 13º)', '55.000,00');
  expect(screen.queryByText(/Imposto a pagar no cenário/)).toBeNull();
  expect(screen.queryByLabelText('Comparação de cenários')).toBeNull();
});

it('HT11 · traz o IR e a previdência do último mês e aplica um aumento a partir de outubro', () => {
  const p = prefillFromPayrollSummary(summary())!;
  p.incompleteYear = true;
  p.forecastHistory = Array.from({ length: 6 }, (_, i) => ({
    month: i + 1, taxableIncomeCents: 800000, regularCents: 800000, withholdingCents: 90000, officialPensionCents: 0,
  }));
  p.input.taxableIncomeCents = 4800000;
  p.input.withholdingCents = 540000;
  render(<AnnualAdjustmentPanel prefill={p} />);
  fireEvent.click(screen.getByText(/Simular até dezembro/));
  expect(screen.getByLabelText('IR retido previsto por mês')).toHaveValue('900,00');
  expect(screen.getByLabelText('Previdência oficial prevista por mês')).toHaveValue('0,00');
  expect(screen.getByText(/vêm do último mês da ficha/)).toBeVisible();
  fireEvent.click(screen.getByLabelText(/O salário muda antes de dezembro/));
  const month = screen.getByLabelText('A partir de');
  expect([...month.querySelectorAll('option')].map(o => o.textContent)).toEqual(
    ['agosto', 'setembro', 'outubro', 'novembro', 'dezembro']);
  fireEvent.change(month, { target: { value: '10' } });
  type('Novo salário tributável por mês', '10.000,00');
  type('Novo IR retido por mês', '1.500,00');
  type('Nova previdência oficial por mês', '0');
  // Julho a setembro a R$ 8.000 e outubro a dezembro a R$ 10.000: renda de R$ 102.000.
  expect(screen.getByText(/Renda tributável da ficha/)).toHaveTextContent('= R$ 102.000,00');
  fireEvent.click(screen.getByLabelText(/Conferi a ficha e os valores/));
  // Referência: (102.000 - 17.640) × 27,5% - 10.904,66 = 12.294,34; retido 12.600,00.
  expect(screen.getByText(/Restituição no cenário/)).toHaveTextContent('305,66');
  fireEvent.click(screen.getByRole('button', { name: 'Manter cenário para comparar' }));
  fireEvent.click(screen.getByLabelText(/O salário muda antes de dezembro/));
  fireEvent.click(screen.getByLabelText(/Conferi a ficha e os valores/));
  expect(screen.getByText(/Saldos simulados entre/)).toHaveTextContent(/305,66 a restituir.*155,66 a restituir/);
  expect(screen.getByText(/A partir de outubro: salário/)).toHaveTextContent('10.000,00');
});

it('HT11 · deixa o IR em branco quando o último mês teve extra', () => {
  const p = prefillFromPayrollSummary(summary())!;
  p.incompleteYear = true;
  p.forecastHistory = Array.from({ length: 6 }, (_, i) => ({
    month: i + 1, taxableIncomeCents: i === 5 ? 1000000 : 800000, regularCents: 800000,
    withholdingCents: i === 5 ? 140000 : 90000, officialPensionCents: 0,
  }));
  p.input.taxableIncomeCents = 5000000;
  p.input.withholdingCents = 590000;
  render(<AnnualAdjustmentPanel prefill={p} />);
  fireEvent.click(screen.getByText(/Simular até dezembro/));
  expect(screen.getByLabelText('IR retido previsto por mês')).toHaveValue('');
  expect(screen.queryByText(/vêm do último mês da ficha/)).toBeNull();
});

describe('Memória local do ajuste anual', () => {
  const input = { calendarYear: 2026, taxableIncomeCents: 9_610_000, withholdingCents: 1_080_000 };
  const result = computeAnnualAdjustment(input);

  it('HT11 · registra no TXT do cenário a mudança de salário e o mês em que começa', () => {
    const memory = annualMemory(result, [], {
      months: 6, taxableIncomeCents: 800_000, withholdingCents: 90_000, officialPensionCents: 0,
      change: { fromMonth: 10, taxableIncomeCents: 1_000_000, withholdingCents: 150_000, officialPensionCents: 0 },
    })!;
    expect(memory).toMatch(/Por mês previsto — salário tributável R\$\s8\.000,00.*\(até setembro\)/);
    expect(memory).toMatch(/A partir de outubro — salário tributável R\$\s10\.000,00, IR retido R\$\s1\.500,00/);
  });

  it('inclui os dois modelos, a versão, a origem e o saldo do ajuste', () => {
    const memory = annualMemory(result, []);
    expect(memory).toContain('Modelo completo');
    expect(memory).toContain('Modelo simplificado');
    expect(memory).toContain('Regras ' + result.ruleVersion);
    expect(memory).toContain(result.legalReferences[0]!.url);
    expect(memory).toContain('128,16');
    expect(memory).toContain('sem projetar meses futuros');
  });

  it('HT08 · separa os créditos de A26-26 e mantém o saldo parcial fora do TXT', () => {
    const computed = computeAnnualAdjustment({
      calendarYear: 2026, taxableIncomeCents: 12_000_000, otherIncomeCents: 78_000_000, withholdingCents: 2_000_000,
      highIncome: { excludedIncomeCents: 0, definitiveTaxCents: 5_000_000, dividendWithholdingCents: 500_000 },
    });
    const memory = annualMemory(computed, []);
    expect(memory).toMatch(/Retenção compensável .*20\.000,00/);
    expect(memory).toMatch(/Imposto definitivo informado sem o 13º .*50\.000,00/);
    expect(memory).toMatch(/Retenção sobre dividendos .*5\.000,00/);
    expect(memory).toContain('depois do complemento');
    expect(memory).toContain('Confira os créditos e o redutor');
    expect(memory).toContain('saldo anual omitido');
    expect(memory).not.toContain('7.755,66');
  });

  it('HT08 · identifica retenção não usada quando as exclusões afastam o mínimo', () => {
    const computed = computeAnnualAdjustment({
      ...input, otherIncomeCents: 55_000_000,
      highIncome: { excludedIncomeCents: 10_000_000, definitiveTaxCents: 0, dividendWithholdingCents: 123_456 },
    });
    const memory = annualMemory(computed, []);
    expect(memory).toMatch(/Exclusões informadas .*100\.000,00/);
    expect(memory).toMatch(/Retenção sobre dividendos .*1\.234,56/);
    expect(memory).toContain('não entraram no saldo');
    expect(memory).toContain('saldo anual omitido');
    expect(memory).not.toContain('depois do complemento');
    expect(annualMemory(result, [])).not.toContain('Conferência de altas rendas');
  });

  it('omite o saldo parcial e recusa cenário pendente ou ano bloqueado', () => {
    const memory = annualMemory(result, ['Ficha incompleta']);
    expect(memory).toContain('Ficha incompleta');
    expect(memory).toContain('saldo anual omitido');
    expect(memory).not.toContain('Restituição estimada');
    expect(annualMemory(result, ['Revisar'], { months: 6, taxableIncomeCents: 800000, withholdingCents: 90000, officialPensionCents: 0 })).toBeNull();
    expect(annualMemory(computeAnnualAdjustment({ ...input, calendarYear: 2099 }), [])).toBeNull();
  });
});

it('orienta a conferir o SPSM sem presumir elegibilidade ao PGBL', () => {
  const p = prefillFromPayrollSummary(summary())!;
  p.input.officialPensionCents = 123456;
  render(<AnnualAdjustmentPanel prefill={p} />);
  fireEvent.click(screen.getByText('Conferir descontos de previdência e SPSM'));
  expect(screen.getByText(/Compare .*com os informes de todas as fontes/)).toHaveTextContent('1.234,56');
  expect(screen.getByText(/Se houver SPSM/)).toBeVisible();
  expect(screen.getByRole('link', { name: /SC Cosit 101/ })).toHaveAttribute('href', 'https://normas.receita.fazenda.gov.br/sijut2consulta/anexoOutros.action?idArquivoBinario=73582');
});
