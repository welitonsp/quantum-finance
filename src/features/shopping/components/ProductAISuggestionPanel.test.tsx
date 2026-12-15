import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ProductAISuggestionPanel from './ProductAISuggestionPanel';

const request = vi.hoisted(() => vi.fn());
vi.mock('../lib/productAiClient', () => ({
  PRODUCT_AI_ENABLED: true,
  buildProductAiRows: (names: string[], sent: string[]) => names.filter(name => !sent.includes(name)).map((description, i) => ({ id: 'p_' + i, description })),
  requestProductAiSuggestions: request,
}));

describe('ProductAISuggestionPanel', () => {
  it('não envia automaticamente e mostra resposta como sugestão sem confirmar', async () => {
    request.mockClear();
    request.mockResolvedValue([{ id: 'p_0', family: 'Arroz', category: 'Mercearia' }]);
    render(<ProductAISuggestionPanel descriptions={['ITEM FICTICIO']} />);
    expect(request).not.toHaveBeenCalled();
    expect(screen.getByText(/Conferir as 1 descrições/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /autorizar envio/i }));
    expect(await screen.findByText('Arroz · Mercearia (sugestão não confirmada)')).toBeInTheDocument();
    expect(request).toHaveBeenCalledWith([{ id: 'p_0', description: 'ITEM FICTICIO' }]);
  });
});
