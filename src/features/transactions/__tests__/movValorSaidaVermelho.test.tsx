// Movimentação: saída em vermelho, entrada em verde, transferência em azul,
// sempre com sinal e leitura por extenso. Só aparência; o valor não muda.
import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { TransactionRow } from '../components/TransactionRow';
import { AMOUNT_TONES, amountKind, amountTone } from '../components/amountTone';
import type { Transaction } from '../../../shared/types/transaction';

function tx(partial: Partial<Transaction>): Transaction {
  return {
    id: 't1',
    description: 'Mercado',
    type: 'saida',
    category: 'Alimentação',
    date: '2026-12-20',
    value_cents: 12345,
    ...partial,
  } as Transaction;
}

function renderRow(t: Transaction) {
  return render(
    <TransactionRow
      tx={t}
      isSelected={false}
      onToggle={vi.fn()}
      onEdit={vi.fn()}
      onDelete={vi.fn()}
      onHistory={vi.fn()}
    />,
  );
}

describe('cor do valor na Movimentação', () => {
  it('classifica pelo tipo, inclusive os nomes antigos', () => {
    expect(amountKind('saida')).toBe('saida');
    expect(amountKind('despesa')).toBe('saida');
    expect(amountKind('entrada')).toBe('entrada');
    expect(amountKind('receita')).toBe('entrada');
    expect(amountKind('transferencia')).toBe('transferencia');
  });

  it('usa só tokens do tema e nunca depende só da cor', () => {
    expect(amountTone('saida')).toEqual(AMOUNT_TONES.saida);
    expect(AMOUNT_TONES.saida.className).toBe('text-quantum-red');
    expect(AMOUNT_TONES.entrada.className).toBe('text-quantum-accent');
    for (const tone of Object.values(AMOUNT_TONES)) {
      expect(tone.sign.trim()).not.toBe('');
      expect(tone.srLabel).toMatch(/ de$/);
    }
  });

  it('saída aparece em vermelho, com menos e "Saída de" para leitor de tela', () => {
    const { container } = renderRow(tx({ type: 'saida' }));
    const amount = container.querySelector('[data-amount-kind]');
    expect(amount?.getAttribute('data-amount-kind')).toBe('saida');
    expect(amount?.className).toContain('text-quantum-red');
    expect(amount?.textContent).toMatch(/^-R\$\s?123,45$/);
    expect(screen.getByText('Saída de')).toBeInTheDocument();
  });

  it('entrada continua verde com mais', () => {
    const { container } = renderRow(tx({ type: 'entrada', description: 'Salário' }));
    const amount = container.querySelector('[data-amount-kind]');
    expect(amount?.className).toContain('text-quantum-accent');
    expect(amount?.textContent).toMatch(/^\+R\$/);
  });

  it('transferência continua azul, sem vermelho', () => {
    const { container } = renderRow(tx({ type: 'transferencia', description: 'Para poupança' }));
    const amount = container.querySelector('[data-amount-kind]');
    expect(amount?.className).toContain('text-blue-400');
    expect(amount?.className).not.toContain('text-quantum-red');
  });
});
