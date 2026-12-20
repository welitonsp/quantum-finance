import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';
import { readDependentCount, saveDependentCount } from './dependentCountStore';

vi.mock('./dependentCountStore', () => ({ readDependentCount: vi.fn(), saveDependentCount: vi.fn() }));
const read = vi.mocked(readDependentCount);
const save = vi.mocked(saveDependentCount);
const count = () => screen.getByLabelText('Dependentes');
const click = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

describe('Dependentes por conta e ano', () => {
  it('carrega, simula sem gravar, salva explicitamente e reaproveita em outro acesso', async () => {
    read.mockResolvedValueOnce(null).mockResolvedValueOnce(1);
    save.mockResolvedValueOnce(true);
    const first = render(<AnnualAdjustmentPanel uid="a" syncDependents />);
    await waitFor(() => expect(count()).toHaveValue('0'));
    expect(read).toHaveBeenCalledWith('a', 2026);
    expect(screen.getByRole('button', { name: 'Remover dependente' })).toBeDisabled();
    click('Adicionar dependente');
    expect(screen.getByLabelText('Dependente 1')).toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    click('Salvar em 2026');
    expect(await screen.findByText('Salvo · 2026')).toBeVisible();
    expect(save).toHaveBeenCalledWith('a', 2026, null, 1);
    first.unmount();
    render(<AnnualAdjustmentPanel uid="a" syncDependents />);
    await waitFor(() => expect(count()).toHaveValue('1'));
    click('Remover dependente');
    expect(count()).toHaveValue('0');
    expect(screen.queryByLabelText('Dependente 1')).toBeNull();
  });

  it('não sobrescreve uma alteração feita pelo outro aparelho', async () => {
    read.mockResolvedValueOnce(1).mockResolvedValueOnce(3);
    save.mockResolvedValueOnce(false);
    render(<AnnualAdjustmentPanel uid="b" syncDependents />);
    await waitFor(() => expect(count()).toHaveValue('1'));
    click('Adicionar dependente');
    click('Salvar em 2026');
    expect(await screen.findByText(/outro dispositivo/)).toBeVisible();
    expect(save).toHaveBeenCalledWith('b', 2026, 1, 2);
    click('Recarregar');
    await waitFor(() => expect(count()).toHaveValue('3'));
  });

  it('isola contas e não confunde falha com zero cadastrado', async () => {
    read.mockResolvedValueOnce(2).mockRejectedValueOnce(new Error());
    const view = render(<AnnualAdjustmentPanel uid="a" syncDependents />);
    await waitFor(() => expect(count()).toHaveValue('2'));
    view.rerender(<AnnualAdjustmentPanel uid="b" syncDependents />);
    expect(await screen.findByText(/Cadastro indisponível/)).toBeVisible();
    expect(count()).toHaveValue('');
    fireEvent.change(count(), { target: { value: '100' } });
    expect(count()).toHaveAttribute('aria-invalid', 'true');
    expect(screen.queryByText('Salvar em 2026')).toBeNull();
  });
});
