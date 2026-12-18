import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { SplitTransactionDialog } from './SplitTransactionDialog';
import { canSplitTransaction, planSplit } from './splitPlan';
import type { Transaction } from '../../shared/types/transaction';

const tx = {
  id: 't1', description: 'MERCADO CENTRAL', value_cents: 30000, value: 300, type: 'saida',
  category: 'Alimentação', date: '2026-12-01',
} as Transaction;

describe('planSplit', () => {
  it('a primeira parte fica com o que sobra, em centavos inteiros', () => {
    const plan = planSplit(30000, [
      { category: 'Alimentação', amount: '' },
      { category: 'Cuidados Pessoais', amount: '49,99' },
      { category: 'Lazer', amount: '0,01' },
    ]);
    expect(plan).toEqual({
      ok: true,
      remainderCents: 25000,
      parts: [
        { category: 'Alimentação', valueCents: 25000 },
        { category: 'Cuidados Pessoais', valueCents: 4999 },
        { category: 'Lazer', valueCents: 1 },
      ],
    });
  });

  it('recusa partes que passam do total, valor vazio e categoria faltando', () => {
    expect(planSplit(30000, [{ category: 'A', amount: '' }, { category: 'B', amount: '300' }]))
      .toMatchObject({ ok: false, message: expect.stringContaining('passam do valor') });
    expect(planSplit(30000, [{ category: 'A', amount: '' }, { category: 'B', amount: '' }]))
      .toMatchObject({ ok: false, message: 'Digite um valor maior que zero na parte 2.' });
    expect(planSplit(30000, [{ category: 'A', amount: '' }, { category: 'B', amount: 'abc' }]))
      .toMatchObject({ ok: false });
    expect(planSplit(30000, [{ category: 'A', amount: '' }, { category: ' ', amount: '10' }]))
      .toMatchObject({ ok: false, message: 'Escolha a categoria da parte 2.' });
    expect(planSplit(30000, [{ category: 'A', amount: '' }])).toMatchObject({ ok: false });
  });

  it('só divide lançamento comum', () => {
    expect(canSplitTransaction(tx)).toBe(true);
    expect(canSplitTransaction({ ...tx, type: 'transferencia' })).toBe(false);
    expect(canSplitTransaction({ ...tx, installmentGroupId: 'g' })).toBe(false);
    expect(canSplitTransaction({ ...tx, isDeleted: true })).toBe(false);
    expect(canSplitTransaction({ ...tx, value_cents: 1 } as Transaction)).toBe(false);
    expect(canSplitTransaction(null)).toBe(false);
  });
});

describe('SplitTransactionDialog', () => {
  it('mostra o que sobra e envia as partes', async () => {
    const onConfirm = vi.fn().mockResolvedValue(undefined);
    const onClose = vi.fn();
    render(<SplitTransactionDialog transaction={tx} categoryNames={['Alimentação', 'Cuidados Pessoais']} onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Categoria da parte 2'), { target: { value: 'Cuidados Pessoais' } });
    fireEvent.change(screen.getByLabelText('Valor da parte 2'), { target: { value: '50' } });
    expect(screen.getByLabelText('Valor da parte 1').textContent).toMatch(/250,00/);
    fireEvent.click(screen.getByRole('button', { name: 'Dividir' }));
    await waitFor(() => expect(onConfirm).toHaveBeenCalledWith([
      { category: 'Alimentação', valueCents: 25000 },
      { category: 'Cuidados Pessoais', valueCents: 5000 },
    ]));
    expect(onClose).toHaveBeenCalled();
  });

  it('não envia nada com valor errado e explica o motivo', () => {
    const onConfirm = vi.fn();
    render(<SplitTransactionDialog transaction={tx} categoryNames={['Alimentação', 'Lazer']} onConfirm={onConfirm} onClose={vi.fn()} />);
    fireEvent.change(screen.getByLabelText('Categoria da parte 2'), { target: { value: 'Lazer' } });
    fireEvent.change(screen.getByLabelText('Valor da parte 2'), { target: { value: '400' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dividir' }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.getByRole('alert').textContent).toMatch(/passam do valor/);
  });

  it('erro do servidor fica na tela, sem fechar', async () => {
    const onClose = vi.fn();
    const onConfirm = vi.fn().mockRejectedValue(new Error('Não foi possível dividir o lançamento.'));
    render(<SplitTransactionDialog transaction={tx} categoryNames={['Alimentação', 'Lazer']} onConfirm={onConfirm} onClose={onClose} />);
    fireEvent.change(screen.getByLabelText('Categoria da parte 2'), { target: { value: 'Lazer' } });
    fireEvent.change(screen.getByLabelText('Valor da parte 2'), { target: { value: '10' } });
    fireEvent.click(screen.getByRole('button', { name: 'Dividir' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível dividir o lançamento.');
    expect(onClose).not.toHaveBeenCalled();
  });

  it('adiciona e tira partes', () => {
    render(<SplitTransactionDialog transaction={tx} categoryNames={['Alimentação']} onConfirm={vi.fn()} onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Adicionar parte/ }));
    expect(screen.getByLabelText('Categoria da parte 3')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar a parte 3' }));
    expect(screen.queryByLabelText('Categoria da parte 3')).not.toBeInTheDocument();
  });

  it('limita a altura do painel à tela e deixa rolar', () => {
    render(<SplitTransactionDialog transaction={tx} categoryNames={['Alimentação']} onConfirm={vi.fn()} onClose={vi.fn()} />);
    const panel = screen.getByRole('dialog');
    expect(panel.className).toContain('max-h-[calc(100dvh-2rem)]');
    expect(panel.className).toContain('overflow-y-auto');
  });
});
