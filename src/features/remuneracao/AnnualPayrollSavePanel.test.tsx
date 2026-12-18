import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import AnnualPayrollSavePanel from './AnnualPayrollSavePanel';
const save = vi.hoisted(() => vi.fn());
vi.mock('./savePayrollPreview', () => ({ savePayrollPreview: save }));

const c = (n: number) => n as Centavos;
const payroll: AnnualPayroll = {
  year: '2031',
  months: Array.from({ length: 12 }, (_, i) => i < 3
    ? { gross: c(500000), discounts: c(100000), net: c(400000), payment: 'liberado' as const }
    : { gross: c(0), discounts: c(0), net: c(0), payment: null }),
  totals: { gross: c(1500000), discounts: c(300000), net: c(1200000) },
  rubrics: [
    { code: '900001', description: 'Base fictícia', nature: 'Provento', months: [c(500000), c(500000), c(500000), ...Array(9).fill(null)], total: c(1500000) },
    { code: '900003', description: 'Retenção fictícia', nature: 'Desconto', months: [c(100000), c(100000), c(100000), ...Array(9).fill(null)], total: c(300000) },
  ],
};
function ready() {
  render(<AnnualPayrollSavePanel uid="sintetico" payroll={payroll} />);
  const button = screen.getByRole('button', { name: 'Salvar 3 meses' }) as HTMLButtonElement;
  expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByLabelText('Fonte pagadora'), { target: { value: 'Fonte fictícia' } });
  fireEvent.click(screen.getByRole('checkbox'));
  return button;
}

describe('Salvar ficha anual', () => {
  beforeEach(() => { save.mockReset(); });
  it('salva mês a mês e só confirma após a resposta do banco', async () => {
    save.mockResolvedValue({ status: 'saved', revision: 1 });
    fireEvent.click(ready());
    expect(await screen.findByText(/Ficha de 2031 concluída no histórico/)).toBeTruthy();
    expect(save.mock.calls.map(call => call[2].reference)).toEqual(['2031-01', '2031-02', '2031-03']);
    expect(save.mock.calls.every(call => call[0] === 'sintetico' && call[1] === 'Fonte fictícia' && call[3] === null)).toBe(true);
  });
  it('para na sessão expirada e reenvia só os meses pendentes', async () => {
    save.mockResolvedValueOnce({ status: 'saved', revision: 1 }).mockResolvedValueOnce({ status: 'session' });
    const button = ready();
    fireEvent.click(button);
    expect(await screen.findByText(/Entre novamente/)).toBeTruthy();
    expect(save).toHaveBeenCalledTimes(2);
    save.mockResolvedValue({ status: 'already_saved', revision: 1 });
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo os meses pendentes' }));
    expect(await screen.findByText(/Ficha de 2031 concluída no histórico/)).toBeTruthy();
    expect(save.mock.calls.slice(2).map(call => call[2].reference)).toEqual(['2031-02', '2031-03']);
  });
  it('mantém versão divergente já salva sem sobrescrever', async () => {
    save.mockResolvedValue({ status: 'review_revision', currentId: 'sintetico', revision: 1 });
    fireEvent.click(ready());
    expect(await screen.findByText(/foram mantidos como estavam/)).toBeTruthy();
    expect(screen.getAllByText('Já existe outra versão; mantida')).toHaveLength(3);
  });
});
