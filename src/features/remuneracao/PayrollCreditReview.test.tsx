import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import PayrollCreditReview from './PayrollCreditReview';
import type { RhnetPreview } from './readRhnetPayslip';

const read = vi.hoisted(() => vi.fn());
vi.mock('./readPayrollCredit', () => ({ readPayrollCredit: read }));
const c = (x: number) => x as Centavos;
const preview = { reference: '2026-01', gross: c(500000), discounts: c(100000), net: c(400000), items: [] } satisfies RhnetPreview;
const credit = { id: 'id-ofx', uid: 'ficticio', accountId: 'banco', source: 'ofx', type: 'entrada', date: '2026-02-03', value_cents: c(400000), description: 'crédito fictício' };
const accounts = [{ id: 'banco', name: 'Conta de teste', type: 'corrente', balance: c(0) }] as const;
function prepare() {
  render(<PayrollCreditReview uid="ficticio" accounts={accounts} preview={preview} format={v => 'R$ ' + String(v / 100)} />);
  fireEvent.change(screen.getByLabelText('Conta do crédito'), { target: { value: 'banco' } });
  fireEvent.change(screen.getByLabelText('Data do crédito no extrato'), { target: { value: '2026-02-03' } });
}

describe('prévia do crédito de remuneração', () => {
  beforeEach(() => { read.mockReset(); });
  it('apresenta apenas o crédito existente e descarta confirmação quando a data muda', async () => {
    read.mockResolvedValue({ status: 'complete', rows: [credit] });
    prepare();
    fireEvent.click(screen.getByRole('button', { name: 'Buscar crédito existente' }));
    expect(await screen.findByText(/Crédito existente: R\$ 4000/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByText(/os descontos não geram outra saída/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Data do crédito no extrato'), { target: { value: '2026-02-04' } });
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/crédito fictício/)).toBeNull();
  });
  it('descarta uma resposta antiga mesmo se a leitura terminar depois da troca de data', async () => {
    let finish!: (value: unknown) => void;
    read.mockImplementation(() => new Promise(resolve => { finish = resolve; }));
    prepare();
    fireEvent.click(screen.getByRole('button', { name: 'Buscar crédito existente' }));
    await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
    const signal = read.mock.calls[0]?.[1] as AbortSignal;
    fireEvent.change(screen.getByLabelText('Data do crédito no extrato'), { target: { value: '2026-02-04' } });
    expect(signal.aborted).toBe(true);
    await act(async () => { finish({ status: 'complete', rows: [credit] }); });
    await waitFor(() => expect(screen.queryByText(/crédito fictício/)).toBeNull());
    expect(screen.queryByRole('checkbox')).toBeNull();
  });
});
