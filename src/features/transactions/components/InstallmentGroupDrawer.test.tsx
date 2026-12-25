import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { load, cancel } = vi.hoisted(() => ({ load: vi.fn(), cancel: vi.fn() }));
vi.mock('../../../shared/services/FirestoreService', () => ({
  FirestoreService: { getInstallmentGroup: load, cancelRemainingInstallments: cancel },
}));

import InstallmentGroupDrawer from './InstallmentGroupDrawer';

const parcel = (index: number, date: string) => ({
  id: `p${index}`, description: 'Compra fictícia', type: 'saida', value_cents: 10_000, date,
  installmentIndex: index, installmentCount: 3, installmentTotalCents: 30_000,
});

const setup = async () => {
  const props = { onClose: vi.fn(), onCanceled: vi.fn() };
  render(<InstallmentGroupDrawer uid="u1" groupId="g1" {...props} />);
  await screen.findByText('1 pagas');
  return props;
};

beforeEach(() => {
  load.mockReset().mockResolvedValue([parcel(1, '2020-01-10'), parcel(2, '2999-02-10'), parcel(3, '2999-03-10')]);
  cancel.mockReset().mockResolvedValue(undefined);
});

describe('InstallmentGroupDrawer', () => {
  it('só parcela futura pode ser cancelada, e só depois de confirmar', async () => {
    const props = await setup();
    expect(screen.queryByRole('button', { name: 'Cancelar parcela 1 e seguintes' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar parcela 2 e seguintes' }));
    expect(cancel).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Não' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar parcela 2 e seguintes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    // Mantém até a parcela 1 e cancela da 2 em diante.
    await waitFor(() => expect(cancel).toHaveBeenCalledWith('u1', 'g1', 1));
    await waitFor(() => expect(props.onCanceled).toHaveBeenCalledOnce());
    expect(props.onClose).toHaveBeenCalledOnce();
  });

  it('falha ao cancelar avisa e mantém a janela aberta', async () => {
    cancel.mockRejectedValue(new Error('x'));
    const props = await setup();
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar parcela 3 e seguintes' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Erro ao cancelar parcelas');
    expect(props.onClose).not.toHaveBeenCalled();
  });
});
