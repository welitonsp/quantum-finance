// QA01 — Radar de Compras: usa o motor real sobre notas fictícias, sem I/O.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import ShoppingRadarCard from './ShoppingRadarCard';

let seq = 0;
function obs(productName: string, store: string, cents: number, observedAt: string): PriceObservation {
  seq += 1;
  return {
    id: `o${seq}`,
    uid: 'u1',
    productName,
    store,
    unitPriceCents: cents as Centavos,
    quantity: '1',
    unit: 'un',
    observedAt,
    createdAt: `${observedAt}T10:00:00Z`,
    schemaVersion: 1,
  } as PriceObservation;
}

const money = (text: string) => (content: string) => content.replace(/\s/g, ' ').includes(text);

describe('ShoppingRadarCard', () => {
  it('não aparece sem nenhum sinal (sem notas, preço igual ou diferença abaixo de R$ 0,50)', () => {
    const { container, rerender } = render(<ShoppingRadarCard observations={[]} onShowPriceHistory={vi.fn()} />);
    expect(container).toBeEmptyDOMElement();

    rerender(
      <ShoppingRadarCard
        observations={[
          obs('arroz 5kg', 'Mercado Alfa', 2500, '2026-11-01'),
          obs('arroz 5kg', 'Mercado Beta', 2549, '2026-11-02'),
        ]}
        onShowPriceHistory={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it('mostra a economia por loja mais barata, soma o total e abre o histórico do produto', () => {
    const onShow = vi.fn();
    render(
      <ShoppingRadarCard
        observations={[
          obs('café 500g', 'Mercado Alfa', 1890, '2026-11-01'),
          obs('café 500g', 'Mercado Beta', 1590, '2026-11-03'),
          obs('leite 1l', 'Mercado Alfa', 549, '2026-11-01'),
          obs('leite 1l', 'Mercado Beta', 489, '2026-11-03'),
        ]}
        onShowPriceHistory={onShow}
      />,
    );
    const radar = screen.getByRole('region', { name: 'Radar de Compras' });
    // 18,90 − 15,90 = 3,00 e 5,49 − 4,89 = 0,60 → 3,60 no total.
    expect(within(radar).getByText(money('R$ 3,60'))).toBeInTheDocument();
    const items = within(radar).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    // A maior economia vem primeiro.
    expect(items[0]).toHaveTextContent('café 500g');
    expect(items[0]).toHaveTextContent('Mercado Beta');
    expect(items[0]!.textContent!.replace(/\s/g, ' ')).toContain('−R$ 3,00');
    expect(items[1]!.textContent!.replace(/\s/g, ' ')).toContain('−R$ 0,60');

    fireEvent.click(within(items[0]!).getByRole('button'));
    expect(onShow).toHaveBeenCalledWith('café 500g');
    expect(screen.queryByText('Subiram de preço')).not.toBeInTheDocument();
  });

  it('avisa quem subiu de preço na mesma loja, com a variação arredondada aos centésimos', () => {
    const onShow = vi.fn();
    render(
      <ShoppingRadarCard
        observations={[
          obs('feijão 1kg', 'Mercado Alfa', 800, '2026-10-01'),
          obs('feijão 1kg', 'Mercado Alfa', 875, '2026-11-01'),
          // Subiu só 2%: abaixo do piso de 3%, não vira alerta.
          obs('açúcar 1kg', 'Mercado Alfa', 500, '2026-10-01'),
          obs('açúcar 1kg', 'Mercado Alfa', 510, '2026-11-01'),
        ]}
        onShowPriceHistory={onShow}
      />,
    );
    expect(screen.getByText('Subiram de preço')).toBeInTheDocument();
    // 800 → 875 = +9,375% → arredonda meio para cima → 938 bps → "+9,38%".
    const alert = screen.getByRole('button', { name: /feijão 1kg/ });
    expect(alert).toHaveTextContent('+9,38%');
    expect(alert).toHaveTextContent('em Mercado Alfa');
    expect(screen.queryByText('açúcar 1kg')).not.toBeInTheDocument();
    // Sem segunda loja não há economia a mostrar.
    expect(screen.queryByText(/de economia potencial/)).not.toBeInTheDocument();

    fireEvent.click(alert);
    expect(onShow).toHaveBeenCalledWith('feijão 1kg');
  });

  it('formata altas pequenas com zero à esquerda nos centésimos', () => {
    render(
      <ShoppingRadarCard
        observations={[
          obs('óleo 900ml', 'Mercado Alfa', 10000, '2026-10-01'),
          obs('óleo 900ml', 'Mercado Alfa', 10305, '2026-11-01'),
        ]}
        onShowPriceHistory={vi.fn()}
      />,
    );
    expect(screen.getByRole('button', { name: /óleo 900ml/ })).toHaveTextContent('+3,05%');
  });

  it('lista no máximo 5 oportunidades e o total soma só as mostradas', () => {
    const products = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const observations = products.flatMap((p, i) => [
      obs(p, 'Mercado Alfa', 1000 + (i + 1) * 100, '2026-11-01'),
      obs(p, 'Mercado Beta', 1000, '2026-11-02'),
    ]);
    render(<ShoppingRadarCard observations={observations} onShowPriceHistory={vi.fn()} />);
    expect(screen.getAllByRole('listitem')).toHaveLength(5);
    expect(screen.queryByText('p1')).not.toBeInTheDocument();
    // 6 + 5 + 4 + 3 + 2 = R$ 20,00 (o p1, de R$ 1,00, ficou de fora).
    expect(screen.getByText(money('R$ 20,00'))).toBeInTheDocument();
  });
});
