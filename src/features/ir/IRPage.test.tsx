import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import IRPage from './IRPage';

vi.mock('../../hooks/useAllTransactions', () => ({
  useAllTransactions: () => ({ transactions: [], loading: false, error: null, reload: vi.fn() }),
}));
vi.mock('./dependentCountStore', () => ({
  readDependentCount: async () => 0, saveDependentCount: vi.fn(),
}));
vi.mock('../remuneracao/readRhnetPayslip', () => ({
  readRhnetDocument: async () => ({ kind: 'annual', preview: { year: '2025' } }),
}));

const income = 'Rendimentos tributáveis no ano (sem o 13º)';

describe('Navegação do IRPF', () => {
  it('separa a simulação do informe e preserva o que foi digitado', async () => {
    render(<IRPage uid="synthetic-user" />);
    await screen.findByRole('button', { name: 'Adicionar dependente' });
    expect(screen.queryByRole('combobox', { name: 'Ano-calendário do informe' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Digitar' }));
    expect(screen.getByLabelText(income)).toHaveFocus();
    fireEvent.change(screen.getByLabelText(income), { target: { value: '125,80' } });
    fireEvent.click(screen.getByRole('button', { name: 'Informe de movimentações' }));
    expect(screen.getByRole('combobox', { name: 'Ano-calendário do informe' })).toBeVisible();
    expect(screen.queryByRole('textbox', { name: income })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Exportar CSV' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Voltar à simulação anual' }));
    expect(screen.getByLabelText(income)).toHaveValue('125,80');
  });

  it('recusa a ficha de outro ano e preserva valores ao cancelar', async () => {
    render(<IRPage uid="synthetic-user" />);
    fireEvent.change(screen.getByLabelText('Imposto retido na fonte (sem o do 13º)'), { target: { value: '12,34' } });
    fireEvent.change(screen.getByLabelText(/Importar ficha anual do RHNet/), {
      target: { files: [new File(['teste'], 'ficha.pdf')] },
    });
    expect(await screen.findByText(/A ficha é de 2025/)).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar importação' }));
    expect(screen.getByLabelText('Imposto retido na fonte (sem o do 13º)')).toHaveValue('12,34');
  });
});
