import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import PayrollSavePanel from './PayrollSavePanel';
const save = vi.hoisted(() => vi.fn());
vi.mock('./savePayrollPreview', () => ({ savePayrollPreview: save }));
const preview = { reference: '2027-01', gross: 500000 as Centavos, discounts: 100000 as Centavos, net: 400000 as Centavos, items: [] } satisfies RhnetPreview;
function review() {
  render(<PayrollSavePanel uid="sintetico" preview={preview} />);
  const button = screen.getByRole('button', { name: /^Salvar folha$/ }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Fonte pagadora'), { target: { value: 'Fonte fictícia' } });
  expect(button.disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  return button;
}

describe('Salvar folha', () => {
  beforeEach(() => { save.mockReset(); });
  it('exige revisão e só diz que gravou após resposta do banco', async () => {
    save.mockResolvedValueOnce({ status: 'saved', revision: 1 });
    fireEvent.click(review());
    expect(await screen.findByText(/Folha salva no histórico/)).toBeTruthy();
    expect(save).toHaveBeenCalledWith('sintetico', 'Fonte fictícia', preview, null);
    expect(screen.queryByRole('button', { name: 'Salvar folha' })).toBeNull();
  });
  it('não oferece sobrescrever folha divergente sem mostrar uma comparação', async () => {
    save.mockResolvedValueOnce({ status: 'review_revision', currentId: 'sintetico', revision: 1 });
    const button = review();
    fireEvent.click(button);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(button.disabled).toBe(true);
    expect(save).toHaveBeenCalledTimes(1);
  });
  it('distingue falha e reenvio já salvo', async () => {
    save.mockResolvedValueOnce({ status: 'unavailable' }).mockResolvedValueOnce({ status: 'already_saved', revision: 1 });
    const button = review();
    fireEvent.click(button);
    expect(await screen.findByText(/Não consegui confirmar o salvamento/)).toBeTruthy();
    fireEvent.click(button);
    expect(await screen.findByText(/Esta folha já está no histórico/)).toBeTruthy();
  });
});

it.each(['saved', 'already_saved'])('oferece a ficha do mesmo ano após confirmação de %s', async status => {
  save.mockResolvedValueOnce({ status, revision: 1, recordId: 'registro-sintetico' });
  const button = review();
  expect(screen.queryByText(/Ver ficha anual/)).toBeNull();
  fireEvent.click(button);
  expect(await screen.findByRole('button', { name: /Ver ficha anual e preparar IR · 2027/ })).toBeInTheDocument();
});
