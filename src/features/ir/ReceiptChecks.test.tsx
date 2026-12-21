import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { it, expect, vi } from 'vitest';
import { toCentavos } from '../../shared/types/money';
import FamilyReview from './FamilyReview';

const read = vi.hoisted(() => vi.fn());
vi.mock('./tax/readReceipt', () => ({ readReceipt: read }));
function start(duplicate = false, mixed = false) {
  const onConfirmed = vi.fn();
  read.mockReset().mockResolvedValue({ name: 'ALUNA EXEMPLO', date: '2026-03-10', amount: 50000, issues: [], needsItemization: mixed });
  const transactions = ['a', 'b'].map((id, index) => ({ id, description: 'Escola ' + id, category: 'Educação',
    type: 'saida' as const, date: '2026-0' + (index + 2) + '-10', value_cents: toCentavos('500'),
    receiptPath: 'u/' + (duplicate ? 'a' : id) + '.pdf' }));
  render(<FamilyReview uid="u" year={2026} dependents={1} payrollHealth={0} onConfirmed={onConfirmed}
    history={{ transactions, loading: false, error: false, reload: vi.fn() }} />);
  fireEvent.click(screen.getByText(/Conferir saúde/));
  expect(read).not.toHaveBeenCalled();
  return { onConfirmed, scan: () => fireEvent.click(screen.getByText(/Conferir PDFs/)) };
}
it('sugere por nome e aplica em lote sem confirmar a despesa', async () => {
  start().scan();
  await waitFor(() => expect(screen.getAllByText(/Data e valor coincidem/)).toHaveLength(2));
  fireEvent.change(screen.getByLabelText(/Conferência de Escola a/), { target: { value: 'Dependente 1' } });
  fireEvent.click(await screen.findByText(/Aplicar sugestões/));
  expect(screen.getByLabelText(/Conferência de Escola b/)).toHaveValue('Dependente 1');
  for (const checkbox of screen.getAllByRole('checkbox')) expect(checkbox).not.toBeChecked();
});
it('não atribui o mesmo anexo a dois pagamentos', async () => {
  const { onConfirmed, scan } = start(true);
  selectBeneficiaries();
  confirmAvailable();
  expect(onConfirmed).toHaveBeenLastCalledWith({ count: 0, education: [0, 0], health: 0 });
  scan();
  await waitFor(() => expect(screen.getByText(/Conferir PDFs.*2\/2/)).toBeInTheDocument());
  for (const check of screen.getAllByRole('checkbox')) expect(check).toBeDisabled();
  expect(read).not.toHaveBeenCalled();
});

function selectBeneficiaries() {
  for (const field of screen.getAllByLabelText(/Conferência de Escola/)) {
    fireEvent.change(field, { target: { value: 'Dependente 1' } });
  }
}
function confirmAvailable() {
  for (const check of screen.getAllByRole('checkbox')) {
    if (!(check as HTMLInputElement).disabled && !(check as HTMLInputElement).checked) fireEvent.click(check);
  }
}
it('retira o valor integral da simulação ao detectar despesa que precisa ser discriminada', async () => {
  const { onConfirmed, scan } = start(false, true);
  selectBeneficiaries();
  confirmAvailable();
  expect(onConfirmed).toHaveBeenLastCalledWith({ count: 2, education: [0, 100000], health: 0 });
  scan();
  const zero = { count: 0, education: [0, 0], health: 0 };
  await waitFor(() => expect(read).toHaveBeenCalledTimes(2));
  await waitFor(() => expect(screen.getByText(/Conferir PDFs.*2\/2/)).toBeInTheDocument());
  expect(onConfirmed).toHaveBeenLastCalledWith(zero);
  read.mockResolvedValue({ name: null, date: null, amount: null, issues: ['Leitura incerta'] });
  scan();
  expect(onConfirmed).toHaveBeenLastCalledWith(zero);
  await waitFor(() => expect(read).toHaveBeenCalledTimes(4));
  expect(onConfirmed).toHaveBeenLastCalledWith(zero);
  for (const check of screen.getAllByRole('checkbox')) expect(check).toBeDisabled();
});
