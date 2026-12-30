import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { latestMonths, loadMonthIndex, loadSavedMonths, restoreMonths } from '../remuneracao/savedPayroll';
import { offerPayrollPrefill } from './tax/payrollHandoff';
import IRPage from './IRPage';

vi.mock('../../hooks/useAllTransactions', () => ({
  useAllTransactions: () => ({ transactions: [], loading: false, error: null, reload: vi.fn() }),
}));
vi.mock('./dependentCountStore', () => ({
  readDependentCount: async () => 0, saveDependentCount: vi.fn(),
}));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: vi.fn() }));
vi.mock('../remuneracao/payrollSaveEnabled', () => ({ PAYROLL_SAVE_ENABLED: true }));
vi.mock('../remuneracao/savedPayroll', async importOriginal => ({
  ...await importOriginal<typeof import('../remuneracao/savedPayroll')>(),
  loadMonthIndex: vi.fn(), loadSavedMonths: vi.fn(),
}));

const taxable = 'Rendimentos tributáveis no ano (sem o 13º)';
const year = 'Ano dos rendimentos';
const index = vi.mocked(loadMonthIndex);
const details = vi.mocked(loadSavedMonths);
const row = (id: string, competence: string, source = 'A', revision = 1) => ({
  id, competence, source_id: source, revision, source: { label: 'Fonte ' + source },
  gross_cents: 650000, withheld_cents: 95000, net_cents: 555000,
});
const jan = row('jan', '2026-01-01');

beforeEach(() => {
  index.mockReset().mockResolvedValue(latestMonths([jan]));
  details.mockReset().mockImplementation(async (_, records) => restoreMonths(records, records.flatMap(({ id }) =>
    ['Subsídio', 'AC4', 'IRRF', 'IPASGO', 'SPSM-GO'].map((label, i) => ({
      label, record_id: id, line_no: i + 1, code: String(i + 1),
      nature: i < 2 ? 'earning' : 'withholding', amount_cents: [600000, 50000, 30000, 5000, 60000][i]!,
    })))));
});

describe('Contracheques salvos no IR', () => {
  it('soma a pensão e inatividade de doze folhas RHNet sem misturar a contribuição do 13º', async () => {
    index.mockResolvedValue(latestMonths(Array.from({ length: 12 }, (_, i) => ({
      ...row('m' + i, '2026-' + String(i + 1).padStart(2, '0') + '-01'),
      withheld_cents: 95000 + (i === 11 ? 60000 : 0), net_cents: 555000 - (i === 11 ? 60000 : 0),
    }))));
    details.mockImplementationOnce(async (_, records) => restoreMonths(records, records.flatMap(({ id }) =>
      ['Subsídio', 'IRRF', 'CONTRIBUICAO PENSAO E INATIVIDADE', 'IPASGO',
        ...(id === 'm11' ? ['CONTRIBUICAO PENSAO E INATIVIDADE 13º'] : [])].map((label, i) => ({
        label, record_id: id, line_no: i + 1, code: String(i + 1),
        nature: i === 0 ? 'earning' : 'withholding', amount_cents: [650000, 30000, 60000, 5000, 60000][i]!,
      })))));
    render(<IRPage uid="conta" />);
    expect(await screen.findByLabelText(taxable)).toHaveValue('78.000,00');
    expect(screen.getByLabelText('Imposto retido na fonte (sem o do 13º)')).toHaveValue('3.600,00');
    expect(screen.getByLabelText('Previdência oficial')).toHaveValue('7.200,00');
    expect(screen.getByLabelText('Pensão alimentícia judicial')).toHaveValue('');
    expect(screen.getByLabelText(/Condição do titular para deduzir/)).toHaveValue('unknown');
  });

  it('carrega só as revisões atuais do ano e mantém AC4 separada do salário', async () => {
    index.mockResolvedValue(latestMonths([jan, row('revisado', jan.competence, 'A', 2),
      row('fev', '2026-02-01'), row('outro', '2025-11-01')]));
    render(<IRPage uid="conta" />);
    expect(await screen.findByLabelText(taxable)).toHaveValue('12.000,00');
    expect(details.mock.calls[0]![1].map(m => m.id)).toEqual(['fev', 'revisado']);
    expect(screen.getByLabelText('Imposto retido na fonte (sem o do 13º)')).toHaveValue('600,00');
    expect(screen.getByLabelText('Previdência oficial')).toHaveValue('1.200,00');
    expect(screen.getByLabelText('Despesas médicas e plano de saúde')).toHaveValue('100,00');
    expect(screen.getByLabelText(/^Outros rendimentos isentos ou exclusivos/)).toHaveValue('1.000,00');
    expect(screen.getByText(/Contracheques · 2 de 12 meses/)).toBeVisible();
    fireEvent.change(screen.getByLabelText(year), { target: { value: '2025' } });
    expect(await screen.findByLabelText(taxable)).toHaveValue('6.000,00');
    expect(details.mock.calls[1]![1].map(m => m.id)).toEqual(['outro']);
  });

  it('pede a fonte quando há mais de uma e nunca soma as duas em silêncio', async () => {
    index.mockResolvedValue(latestMonths([jan, row('outra', jan.competence, 'B')]));
    render(<IRPage uid="conta" />);
    const button = await screen.findByRole('button', { name: 'Fonte B' });
    expect(details).not.toHaveBeenCalled();
    fireEvent.click(button);
    expect(await screen.findByLabelText(taxable)).toHaveValue('6.000,00');
    expect(details.mock.calls[0]![1].map(m => m.source)).toEqual(['B']);
  });

  it('mantém a ficha escolhida, inclusive ao voltar ao ano dela', async () => {
    offerPayrollPrefill('conta', { input: { calendarYear: 2026, taxableIncomeCents: 12345, withholdingCents: 0 }, missingData: [] });
    render(<IRPage uid="conta" />);
    expect(screen.getByLabelText(taxable)).toHaveValue('123,45');
    expect(index).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText(year), { target: { value: '2025' } });
    expect(await screen.findByLabelText(taxable)).toHaveValue('');
    expect(screen.getByText(/Salve os contracheques de 2025/)).toBeVisible();
    fireEvent.change(screen.getByLabelText(year), { target: { value: '2026' } });
    expect(await screen.findByText('Salvo · 2026')).toBeVisible();
    expect(screen.getByLabelText(taxable)).toHaveValue('123,45');
    expect(details).not.toHaveBeenCalled();
  });

  it('permite tentar de novo sem tratar erro como ano vazio', async () => {
    index.mockRejectedValueOnce(new Error('offline'));
    render(<IRPage uid="conta" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar novamente' }));
    expect(await screen.findByLabelText(taxable)).toHaveValue('6.000,00');
  });

  it('descarta resposta tardia após optar por digitar', async () => {
    let release!: () => void;
    index.mockImplementationOnce(() => new Promise(resolve => { release = () => resolve(latestMonths([jan])); }));
    render(<IRPage uid="conta" />);
    fireEvent.click(screen.getByRole('button', { name: 'Preencher manualmente' }));
    fireEvent.change(screen.getByLabelText(taxable), { target: { value: '21,90' } });
    await act(async () => release());
    expect(index.mock.calls[0]![1].aborted).toBe(true);
    expect(screen.queryByText(/Salve os contracheques/)).not.toBeInTheDocument();
    expect(details).not.toHaveBeenCalled();
    expect(screen.getByLabelText(taxable)).toHaveValue('21,90');
  });
});
