import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Transaction } from '../../shared/types/transaction';

const { history, save } = vi.hoisted(() => ({ history: vi.fn(), save: vi.fn() }));
vi.mock('../../shared/lib/txDate', async original => ({ ...await original<object>(), todayLocalISO: () => '2026-12-24' }));
vi.mock('../../shared/services/supabase/transactionRepoSupabase', () => ({ listTransactionsInPeriodForDedupe: history }));
vi.mock('../../shared/services/FirestoreService', () => ({ FirestoreService: { saveAllTransactions: save } }));
vi.mock('../../hooks/useCategoryRules', () => ({ useCategoryRules: () => ({ asUserRules: [] }) }));
import { PasteSmsSheet } from './PasteSmsSheet';

const SMS = 'Compra aprovada no seu CARTAO FICTICIO final 1234 - MERCADO DO SOL valor RS 6,24 em 23/12, as 07h31.';
const one = { id: 'c1', name: 'Um', closingDay: 29 };
const two = { id: 'c2', name: 'Dois', closingDay: 10 };
const show = (cards = [one], onClose = vi.fn()) => {
  render(<PasteSmsSheet uid="u" cards={cards} transactions={[]} onClose={onClose} />);
  return onClose;
};
const paste = (text: string) => fireEvent.change(screen.getByLabelText(/Copie o SMS/), { target: { value: text } });

describe('PasteSmsSheet', () => {
  beforeEach(() => {
    history.mockReset().mockResolvedValue({ status: 'complete', rows: [] });
    save.mockReset().mockResolvedValue({ added: 1, duplicates: 0, invalid: 0 });
  });

  it('só grava depois do toque, no cartão e com a identidade do SMS', async () => {
    const onClose = show();
    paste(SMS);
    const button = await screen.findByRole('button', { name: /Lançar 1 compra, R\$\s*6,24/ });
    expect(save).not.toHaveBeenCalled();
    fireEvent.click(button);
    await waitFor(() => expect(onClose).toHaveBeenCalledOnce());
    expect(save).toHaveBeenCalledWith('u', [expect.objectContaining({
      description: 'MERCADO DO SOL', value_cents: 624, type: 'saida', date: '2026-12-23', cardId: 'c1', source: 'manual',
      fitId: 'sms:2026-12-23T07:31:1234:mercadodosol',
    })]);
  });

  it('sem conferir o que já existe, não oferece gravar', async () => {
    history.mockResolvedValue({ status: 'unavailable' });
    show();
    paste(SMS);
    expect(await screen.findByText(/nada foi gravado/)).toBeVisible();
    expect(screen.queryByRole('button', { name: /Lançar/ })).not.toBeInTheDocument();
    history.mockResolvedValue({ status: 'complete', rows: [] });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir de novo' }));
    expect(await screen.findByRole('button', { name: /Lançar 1 compra/ })).toBeEnabled();
  });

  it('a compra que já está na fatura vem desmarcada, mas a pessoa decide', async () => {
    history.mockResolvedValue({ status: 'complete', rows: [{
      id: 't', description: 'MERCADO DO SOL', value_cents: 624, type: 'saida', category: 'Casa', date: '2026-12-23', source: 'pdf', cardId: 'c1',
    } as Transaction] });
    show();
    paste(SMS);
    expect(await screen.findByText('Já está na fatura importada.')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Nada novo para lançar' })).toBeDisabled();
    fireEvent.click(screen.getByRole('checkbox'));
    expect(screen.getByRole('button', { name: /Lançar 1 compra/ })).toBeEnabled();
  });

  it('com mais de um cartão, pergunta antes', async () => {
    show([one, two]);
    paste(SMS);
    expect(history).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Em qual cartão entram?'), { target: { value: 'c2' } });
    await screen.findByRole('button', { name: /Lançar 1 compra/ });
    expect(history).toHaveBeenCalledWith('2026-11-18', '2027-01-27', null, 'c2');
  });

  it('mostra o que não reconheceu e mantém o texto se a gravação falhar', async () => {
    save.mockRejectedValue(new Error('x'));
    const onClose = show();
    paste(`${SMS} Estorno na LOJA`);
    expect(await screen.findByText('Estorno na LOJA')).toBeVisible();
    fireEvent.click(await screen.findByRole('button', { name: /Lançar 1 compra/ }));
    expect(await screen.findByText(/Não foi possível gravar agora/)).toBeVisible();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText(/Copie o SMS/)).toHaveValue(`${SMS} Estorno na LOJA`);
  });
});
