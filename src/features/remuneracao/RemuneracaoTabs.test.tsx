import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import RemuneracaoPanel from './RemuneracaoPanel';

const read = vi.hoisted(() => vi.fn());
vi.mock('../../contexts/PrivacyContext', () => ({ usePrivacy: () => ({ isPrivacyMode: false }) }));
vi.mock('./readRhnetPayslip', () => ({ readRhnetDocument: read, RhnetReadError: class extends Error {} }));

const pick = () => fireEvent.change(screen.getByLabelText(/Selecionar/), {
  target: { files: [new File(['x'], 'sintetico.pdf', { type: 'application/pdf' })] },
});

describe('Remuneração em abas', () => {
  it('a aba Contracheque recusa a ficha anual e leva à aba Ficha anual', async () => {
    read.mockResolvedValue({ kind: 'annual', preview: { year: '2031', months: [], totals: {}, rubrics: [] } });
    const onSwitchMode = vi.fn();
    render(<RemuneracaoPanel uid="sintetico" mode="monthly" onSwitchMode={onSwitchMode} />);
    expect(screen.getByRole('heading', { name: 'Contracheque mensal' })).toBeTruthy();
    pick();
    expect(await screen.findByText(/Este PDF é uma ficha financeira anual/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ir para Ficha anual' }));
    expect(onSwitchMode).toHaveBeenCalledWith('annual');
  });

  it('a aba Ficha anual recusa o contracheque e leva à aba Contracheque', async () => {
    read.mockResolvedValue({ kind: 'monthly', preview: { reference: '2031-01', gross: 0, discounts: 0, net: 0, items: [] } });
    const onSwitchMode = vi.fn();
    render(<RemuneracaoPanel uid="sintetico" mode="annual" onSwitchMode={onSwitchMode} />);
    expect(screen.getByRole('heading', { name: 'Ficha financeira anual' })).toBeTruthy();
    pick();
    expect(await screen.findByText(/Este PDF é um contracheque mensal/)).toBeTruthy();
    expect(screen.queryByText('Totais conferidos até o centavo.')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Ir para Contracheque' }));
    expect(onSwitchMode).toHaveBeenCalledWith('monthly');
  });
});
