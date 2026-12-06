import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ShoppingListForm, { draftToPayload } from '../components/ShoppingListForm';

const draft = (over: Partial<Parameters<typeof draftToPayload>[0]> = {}) => ({
  productName: 'Arroz', quantity: '2', unit: 'kg' as const, estimatedUnitPrice: '12,50', notes: '', store: '', ...over,
});

describe('draftToPayload — validação do item de compra', () => {
  it('aceita item válido com vírgula decimal e calcula o total em centavos', () => {
    const r = draftToPayload(draft({ quantity: '1,5' }));
    expect(r).toEqual({
      ok: true,
      payload: {
        productName: 'Arroz', quantity: '1,5', unit: 'kg',
        estimatedUnitPriceCents: 1250, estimatedTotalCents: 1875, checked: false,
      },
    });
  });

  it.each([
    ['nome vazio', { productName: '   ' }, /nome do produto/i],
    ['quantidade texto', { quantity: 'abc' }, /quantidade inválida/i],
    ['quantidade zero', { quantity: '0' }, /quantidade inválida/i],
    ['quantidade negativa', { quantity: '-1' }, /quantidade inválida/i],
    ['preço ilegível', { estimatedUnitPrice: 'abc' }, /preço/i],
    ['preço zero', { estimatedUnitPrice: '0' }, /preço/i],
    ['nome longo', { productName: 'x'.repeat(121) }, /muito longo/i],
    ['loja longa', { store: 'x'.repeat(81) }, /loja/i],
  ])('recusa %s', (_label, over, msg) => {
    const r = draftToPayload(draft(over));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toMatch(msg);
  });
});

describe('ShoppingListForm', () => {
  it('não adiciona item com quantidade inválida e mostra o motivo', () => {
    const onSave = vi.fn();
    render(<ShoppingListForm onSave={onSave} onClose={() => {}} />);
    fireEvent.change(screen.getByPlaceholderText('Nome do produto *'), { target: { value: 'Leite' } });
    fireEvent.change(screen.getByPlaceholderText('Qtd'), { target: { value: 'abc' } });
    fireEvent.change(screen.getByPlaceholderText('R$ unit.'), { target: { value: '5,00' } });
    fireEvent.click(screen.getByRole('button', { name: /adicionar/i }));
    expect(screen.getByText(/quantidade inválida/i)).toBeInTheDocument();
    expect(screen.queryByText('Leite')).toBeNull();
  });
});
