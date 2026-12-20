import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { toCentavos } from '../../shared/types/money';
import FamilyReview from './FamilyReview';

const read = vi.hoisted(() => vi.fn());
vi.mock('./tax/readReceipt', () => ({ readReceipt: read }));
function start(duplicate = false) {
  read.mockReset().mockResolvedValue({ name: 'ALUNA EXEMPLO', date: '2026-03-10', amount: 50000, issues: [] });
  const transactions = ['a', 'b'].map((id, index) => ({ id, description: 'Escola ' + id, category: 'Educação',
    type: 'saida' as const, date: '2026-0' + (index + 2) + '-10', value_cents: toCentavos('500'),
    receiptPath: 'u/' + (duplicate ? 'a' : id) + '.pdf' }));
  render(<FamilyReview uid="u" year={2026} dependents={1} payrollHealth={0}
    history={{ transactions, loading: false, error: false, reload: vi.fn() }} />);
  fireEvent.click(screen.getByText(/Conferir saúde/));
  expect(read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText(/Conferir PDFs/));
}
it('sugere por nome e aplica em lote sem confirmar a despesa', async () => {
  start();
  await waitFor(() => expect(screen.getAllByText(/Data e valor coincidem/)).toHaveLength(2));
  fireEvent.change(screen.getByLabelText(/Conferência de Escola a/), { target: { value: 'Dependente 1' } });
  fireEvent.click(await screen.findByText(/Aplicar sugestões/));
  expect(screen.getByLabelText(/Conferência de Escola b/)).toHaveValue('Dependente 1');
  for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
});
it('não atribui o mesmo anexo a dois pagamentos', async () => {
  start(true);
  await waitFor(() => expect(screen.getAllByText(/Anexo repetido/)).toHaveLength(2));
  expect(read).not.toHaveBeenCalled();
});
