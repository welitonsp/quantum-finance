import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { Centavos } from '../../shared/types/money';
import type { CreditCard, RecurringTask } from '../../shared/types/transaction';
import { BillForm } from './BillForm';
import { RegisteredBills, taskSchedule } from './RegisteredBills';

const card = { id: 'c1', name: 'Visa Fictício', limit: 1000, closingDay: 5, dueDay: 15, color: '#000', active: true } as CreditCard;
const task = (over: Partial<RecurringTask> & Pick<RecurringTask, 'id' | 'description'>): RecurringTask =>
  ({ value: 0, category: 'Moradia', dueDay: 10, active: true, frequency: 'mensal', type: 'saida', ...over });
const props = {
  loading: false, failed: false, accounts: [], cards: [card],
  onToggle: vi.fn().mockResolvedValue(undefined), onDelete: vi.fn(), onTrack: vi.fn(), onUntrack: vi.fn(),
};

describe('RegisteredBills', () => {
  it('soma só o que se repete, diz como cada conta é paga e separa receitas', () => {
    render(<RegisteredBills {...props} tasks={[
      task({ id: 'a', description: 'Condomínio', value_cents: 50_000 as Centavos, autoPost: false }),
      task({ id: 'b', description: 'Internet', value_cents: 10_000 as Centavos }),
      task({ id: 'c', description: 'Streaming', value_cents: 4_000 as Centavos, cardId: 'c1' }),
      task({ id: 'd', description: 'IPTU', value_cents: 90_000 as Centavos, startDate: '2099-03-10', endDate: '2099-03-10', autoPost: false }),
      task({ id: 'e', description: 'Boleto pago', startDate: '2026-01-10', endDate: '2026-01-10', lastExecutedMonth: '2026-01' }),
      task({ id: 'f', description: 'Salário', type: 'entrada', value_cents: 500_000 as Centavos }),
    ]} />);
    expect(screen.getByTestId('cadastradas-resumo')).toHaveTextContent('640,00');
    expect(screen.getByTestId('cadastradas-resumo')).toHaveTextContent('7.680,00');
    const list = screen.getByTestId('contas-cadastradas');
    expect(list).toHaveTextContent('Todo mês, dia 10 · você paga');
    expect(list).toHaveTextContent('Todo mês, dia 10 · débito automático');
    expect(list).toHaveTextContent('no cartão Visa Fictício');
    expect(list).toHaveTextContent('Uma vez, em 10/03/2099');
    expect(list).not.toHaveTextContent('Boleto pago');
    expect(list).not.toHaveTextContent('Salário');
    expect(screen.getByTestId('receitas-cadastradas')).toHaveTextContent('Salário');
  });

  it('pausa, reativa e pede a exclusão', async () => {
    const paused = task({ id: 'b', description: 'Academia', active: false });
    render(<RegisteredBills {...props} tasks={[paused, task({ id: 'a', description: 'Condomínio' })]} />);
    expect(screen.getByText('Pausada')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Reativar Academia' }));
    await waitFor(() => expect(props.onToggle).toHaveBeenCalledWith(paused));
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Academia' }));
    expect(props.onDelete).toHaveBeenCalledWith(paused);
  });

  it('descreve conta anual com ajuste de dia útil e data final', () => {
    expect(taskSchedule(task({ id: 'x', description: 'IPVA', frequency: 'anual', dueMonth: 3, businessDayRule: 'postergar', endDate: '2030-03-10' })))
      .toBe('Todo ano, 10 de março (próximo dia útil), até 10/03/2030');
  });
});

describe('BillForm: como é paga', () => {
  const open = (cards: CreditCard[] = [card]) => {
    const onSave = vi.fn().mockResolvedValue('id');
    render(<BillForm categories={['Moradia']} accounts={[]} cards={cards} onSave={onSave} onDone={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Nome da conta'), { target: { value: 'Conta fictícia' } });
    fireEvent.change(screen.getByLabelText('Valor (R$)'), { target: { value: '100,50' } });
    fireEvent.change(screen.getByLabelText('Primeiro vencimento'), { target: { value: '2027-01-31' } });
    return onSave;
  };
  const save = () => fireEvent.click(screen.getByRole('button', { name: 'Salvar conta' }));

  it.each([
    ['Eu pago', { autoPost: false, cardId: null }],
    ['Débito automático', { autoPost: true, cardId: null }],
    ['Cartão', { autoPost: true, cardId: 'c1', accountId: null }],
  ])('%s', async (label, expected) => {
    const onSave = open();
    fireEvent.click(screen.getByRole('radio', { name: label }));
    save();
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    expect(onSave.mock.calls[0]![0]).toMatchObject({ ...expected, value: 100.5, startDate: '2027-01-31', dueDay: 31, frequency: 'mensal' });
    expect(onSave.mock.calls[0]![0]).not.toHaveProperty('endDate');
  });

  it('sem cartão cadastrado não oferece cartão, e conta avulsa só existe para quem paga', () => {
    open([]);
    expect(screen.queryByRole('radio', { name: 'Cartão' })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Repete'), { target: { value: 'unica' } });
    fireEvent.click(screen.getByRole('radio', { name: 'Débito automático' }));
    expect(screen.getByLabelText('Repete')).toHaveValue('mensal');
    expect(within(screen.getByLabelText('Repete')).queryByText('Não repete')).not.toBeInTheDocument();
  });

  it('recusa data final antes do primeiro vencimento', () => {
    const onSave = open();
    fireEvent.change(screen.getByLabelText(/Última cobrança/), { target: { value: '2027-01-30' } });
    save();
    expect(screen.getByRole('alert')).toHaveTextContent('não pode ser antes');
    expect(onSave).not.toHaveBeenCalled();
  });
});
