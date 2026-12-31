import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';

const { find, searchAll } = vi.hoisted(() => ({ find: vi.fn(), searchAll: vi.fn() }));
vi.mock('./useBills', () => ({ findPaymentCandidates: find }));

vi.mock('../statementMatch/statementSearch', async (importOriginal) => ({
  ...await importOriginal<typeof import('../statementMatch/statementSearch')>(), searchStatement: searchAll,
}));

import { PayBillForm } from './PayBillForm';
import { FinalInstallmentError, mapBill } from './bills';

const bill = mapBill({
  kind: 'conta', ref_id: 't1', month: '2026-12', description: 'Condomínio', category: 'Moradia',
  amount_cents: 123_456, due_date: '2026-12-20', status: 'atrasada', auto_post: false, frequency: 'mensal',
});
const confirm = () => screen.findByRole('button', { name: 'Confirmar pagamento' });

describe('PayBillForm', () => {
  beforeEach(() => { find.mockReset().mockResolvedValue([]); });

  it('procura o lançamento antes de liberar e envia centavos inteiros', async () => {
    const onPay = vi.fn().mockResolvedValue(undefined);
    render(<PayBillForm bill={bill} accounts={[]} onPay={onPay} />);
    expect(screen.getByRole('button', { name: 'Conferindo lançamentos...' })).toBeDisabled();
    fireEvent.click(await confirm());
    await waitFor(() => expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ valueCents: 123_456, transactionId: undefined })));
    expect(find).toHaveBeenCalledWith(123_456, '2026-12-20');
  });

  it('com um lançamento igual, exige a escolha e liga em vez de criar outro', async () => {
    find.mockResolvedValue([{ id: 'tx9', description: 'BOLETO COND', date: '2026-12-19', valueCents: 123_456 }]);
    const onPay = vi.fn().mockResolvedValue(undefined);
    render(<PayBillForm bill={bill} accounts={[]} onPay={onPay} />);
    fireEvent.click(await confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('Escolha o lançamento do extrato');
    expect(onPay).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText(/BOLETO COND/));
    fireEvent.click(await confirm());
    await waitFor(() => expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ transactionId: 'tx9', paidOn: '2026-12-19' })));
  });

  it('na parcela de dívida, liga o Pix de valor parecido e usa o valor dele', async () => {
    find.mockResolvedValue([{ id: 'tx1', description: 'PIX PROPRIO', date: '2026-12-10', valueCents: 124_000 }]);
    const onPay = vi.fn().mockResolvedValue(undefined);
    render(<PayBillForm bill={{ ...bill, kind: 'divida' }} accounts={[]} onPay={onPay} />);
    fireEvent.click(await screen.findByLabelText(/PIX PROPRIO.*10\/12.*R\$\s1\.240,00/));
    fireEvent.click(await confirm());
    await waitFor(() => expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ transactionId: 'tx1', valueCents: 124_000 })));
    expect(find).toHaveBeenCalledWith(123_456, '2026-12-20', 't1');
  });

  it('sem nada parecido, a pessoa procura no extrato e o valor do lançamento vale', async () => {
    searchAll.mockResolvedValue([{ id: 'tx7', description: 'PIX SINDICO', date: '2026-12-18', valueCents: 90_000 }]);
    const onPay = vi.fn().mockResolvedValue(undefined);
    render(<PayBillForm bill={{ ...bill, kind: 'divida' }} accounts={[]} onPay={onPay} />);
    fireEvent.click(screen.getByRole('button', { name: 'Procurar no extrato' }));
    fireEvent.change(screen.getByLabelText('Procurar no extrato por nome ou valor'), { target: { value: 'sindico' } });
    fireEvent.click(await screen.findByLabelText(/PIX SINDICO/));
    expect(searchAll).toHaveBeenLastCalledWith(expect.objectContaining({ text: 'sindico' }));
    expect(screen.getByText(/É menos que a parcela/)).toBeInTheDocument();
    fireEvent.click(await confirm());
    await waitFor(() => expect(onPay).toHaveBeenCalledWith(expect.objectContaining({ transactionId: 'tx7', valueCents: 90_000, paidOn: '2026-12-18' })));
  });

  it('avisa quando não deu para conferir o extrato e quando o pagamento falha', async () => {
    find.mockRejectedValue(new Error('rede'));
    render(<PayBillForm bill={bill} accounts={[]} onPay={vi.fn().mockRejectedValue(new Error('x'))} />);
    expect(await screen.findByText(/Não deu para conferir/)).toBeInTheDocument();
    fireEvent.click(await confirm());
    expect(await screen.findByText(/Não foi possível registrar o pagamento/)).toBeInTheDocument();
  });

  it('na última parcela de uma dívida, explica por que o valor menor foi recusado', async () => {
    render(<PayBillForm bill={{ ...bill, kind: 'divida' }} accounts={[]} onPay={vi.fn().mockRejectedValue(new FinalInstallmentError())} />);
    expect(screen.getByText(/O saldo em Dívidas é atualizado junto/)).toBeInTheDocument();
    fireEvent.click(await confirm());
    expect(await screen.findByRole('alert')).toHaveTextContent('precisa quitar o saldo da dívida');
  });

  it('recusa valor zero e data futura', async () => {
    const onPay = vi.fn();
    render(<PayBillForm bill={bill} accounts={[]} onPay={onPay} />);
    fireEvent.change(screen.getByLabelText('Data do pagamento'), { target: { value: '2999-01-01' } });
    fireEvent.click(await confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('futuro');
    fireEvent.change(screen.getByLabelText('Valor pago (R$)'), { target: { value: '0' } });
    fireEvent.click(await confirm());
    expect(screen.getByRole('alert')).toHaveTextContent('maior que zero');
    expect(onPay).not.toHaveBeenCalled();
  });
});
