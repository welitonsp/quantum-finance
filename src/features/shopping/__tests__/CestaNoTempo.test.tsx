import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import CestaNoTempoCard from '../components/CestaNoTempoCard';
import PackageCompareCard from '../components/PackageCompareCard';
import type { RestockSuggestion } from '../lib/restock';
import type { Centavos } from '../../../shared/types/money';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));
afterEach(() => cleanup());

const c = (n: number) => n as Centavos;
const leite: RestockSuggestion = {
  productKey: 'leite italac 1l', displayName: 'leite italac 1l', lastBoughtOn: '2026-12-08', everyDays: 7,
  dueInDays: 0, purchases: 3, lastUnitPriceCents: c(489), lastStore: 'Loja A', quantity: '2', unit: 'un',
};

describe('CestaNoTempoCard', () => {
  it('explica o que falta quando ainda não há histórico', () => {
    render(<CestaNoTempoCard restock={[]} inflation={null} onCreateRestockList={vi.fn()} />);
    expect(screen.getByTestId('cesta-no-tempo')).toHaveTextContent(/duas compras do mesmo produto/);
  });

  it('lista o que deve estar acabando e cria a lista de reposição', async () => {
    const onCreate = vi.fn().mockResolvedValue(undefined);
    render(<CestaNoTempoCard restock={[leite]} inflation={null} onCreateRestockList={onCreate} />);
    expect(screen.getByTestId('reposicao')).toHaveTextContent(/leite italac 1l.*a cada 7 dias · hoje/);
    fireEvent.click(screen.getByRole('button', { name: 'Criar lista com este item' }));
    await waitFor(() => expect(onCreate).toHaveBeenCalledWith([leite]));
  });

  it('mostra quanto a cesta subiu e o que mais subiu', () => {
    render(
      <CestaNoTempoCard
        restock={[]}
        onCreateRestockList={vi.fn()}
        inflation={{
          bps: 714, firstTotalCents: c(2800), lastTotalCents: c(3000), products: 2,
          from: '2026-06-01', to: '2026-12-01',
          topRises: [{ productKey: 'arroz', displayName: 'arroz', store: 'Loja A', fromCents: c(2000), toCents: c(2200), fromDate: '2026-06-01', toDate: '2026-12-01', bps: 1000 }],
          items: [],
        }}
      />,
    );
    const box = screen.getByTestId('inflacao-cesta');
    expect(box).toHaveTextContent(/Sua cesta subiu \+7,14% de 01\/06\/2026 a 01\/12\/2026/);
    expect(box).toHaveTextContent(/Mais subiram: arroz \(\+10,00%\)/);
  });
});

describe('CestaNoTempoCard com o IPCA', () => {
  const inflation = {
    bps: 714, firstTotalCents: c(2800), lastTotalCents: c(3000), products: 2,
    from: '2026-06-01', to: '2026-12-01', topRises: [], items: [],
  };

  it('compara a cesta com a alimentação no domicílio do IBGE', () => {
    render(
      <CestaNoTempoCard
        restock={[]}
        onCreateRestockList={vi.fn()}
        inflation={inflation}
        official={{ fromMonth: '2026-07', toMonth: '2026-12', lastPublished: '2026-12', bps: 214, partial: false, diffBps: 500 }}
      />,
    );
    const line = screen.getByTestId('inflacao-oficial');
    expect(line).toHaveTextContent(/alimentação no domicílio do IPCA \(IBGE\) no mesmo período, a cesta teria variado \+2,14%/);
    expect(line).toHaveTextContent(/Sua cesta ficou 5,00 pontos percentuais acima da inflação oficial/);
  });

  it('com meses ainda não divulgados, não diz acima ou abaixo', () => {
    render(
      <CestaNoTempoCard
        restock={[]}
        onCreateRestockList={vi.fn()}
        inflation={inflation}
        official={{ fromMonth: '2026-07', toMonth: '2026-12', lastPublished: '2026-10', bps: null, partial: true, diffBps: null }}
      />,
    );
    const line = screen.getByTestId('inflacao-oficial');
    expect(line).toHaveTextContent(/só até out\/2026/);
    expect(line).not.toHaveTextContent(/acima|abaixo/);
  });

  it('não mostra a linha oficial sem dados do IBGE', () => {
    render(<CestaNoTempoCard restock={[]} onCreateRestockList={vi.fn()} inflation={inflation} official={null} />);
    expect(screen.queryByTestId('inflacao-oficial')).toBeNull();
  });
});

describe('PackageCompareCard', () => {
  it('não aparece sem comparação e mostra a embalagem mais em conta', () => {
    const { container } = render(<PackageCompareCard comparisons={[]} />);
    expect(container).toBeEmptyDOMElement();
    render(
      <PackageCompareCard
        comparisons={[{
          family: 'Arroz', per: 'kg', spreadCents: c(229),
          options: [
            { productName: 'arroz 5kg', store: 'Loja A', unitPriceCents: c(2349), perBase: { cents: c(470), per: 'kg' }, observedAt: '2026-12-14' },
            { productName: 'arroz 1kg', store: 'Loja A', unitPriceCents: c(699), perBase: { cents: c(699), per: 'kg' }, observedAt: '2026-12-14' },
          ],
        }]}
      />,
    );
    expect(screen.getByTestId('preco-por-kg')).toHaveTextContent(/Mais em conta: arroz 5kg a R\$\s*4,70\/kg/);
  });
});
