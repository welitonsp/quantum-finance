import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import MarketBudgetCard from '../components/MarketBudgetCard';
import ShoppingListView from '../components/ShoppingListView';
import type { PriceObservation, ShoppingList, ShoppingListItem } from '../../../shared/types/shopping';
import type { Centavos } from '../../../shared/types/money';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

afterEach(() => cleanup());

const c = (n: number) => n as Centavos;

function item(id: string, productName: string, estimated: number, quantity = '1'): ShoppingListItem {
  return {
    id, productName, quantity, unit: 'un',
    estimatedUnitPriceCents: c(estimated), estimatedTotalCents: c(estimated),
    checked: false, createdAt: '2026-12-01',
  };
}

function list(items: ShoppingListItem[]): ShoppingList {
  return {
    id: 'l1', uid: 'u1', name: 'Compra da semana', status: 'open',
    estimatedTotalCents: c(items.reduce((a, it) => a + it.estimatedTotalCents, 0)),
    items, createdAt: '2026-12-01', updatedAt: '2026-12-01', schemaVersion: 1,
  };
}

let seq = 0;
function obs(productName: string, store: string, cents: number): PriceObservation {
  seq += 1;
  return {
    id: `o${seq}`, uid: 'u1', productName, store, unitPriceCents: c(cents),
    quantity: '1', unit: 'un', observedAt: '2026-12-14',
    createdAt: `2026-12-14T00:00:${String(seq).padStart(2, '0')}Z`, schemaVersion: 1,
  };
}

function view(props: Partial<Parameters<typeof ShoppingListView>[0]> & { list: ShoppingList }) {
  return render(
    <ShoppingListView
      month="2026-12" onBack={vi.fn()} onCheckItem={vi.fn()} onRemoveItem={vi.fn()} onFinish={vi.fn()} onShowPriceHistory={vi.fn()}
      {...props}
    />,
  );
}

describe('MarketBudgetCard', () => {
  it('sem orçamento, pede o teto e salva em reais', async () => {
    const onSave = vi.fn().mockResolvedValue(undefined);
    render(<MarketBudgetCard summary={null} monthLabel="dezembro" historyComplete onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Teto do mercado no mês'), { target: { value: '1.200,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(onSave).toHaveBeenCalledWith(1200.5));
  });

  it('não salva valor vazio ou zero', () => {
    const onSave = vi.fn();
    render(<MarketBudgetCard summary={null} monthLabel="dezembro" historyComplete onSave={onSave} />);
    fireEvent.change(screen.getByLabelText('Teto do mercado no mês'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(onSave).not.toHaveBeenCalled();
  });

  it('mostra gasto, sobra e o que as listas abertas fazem com o teto', () => {
    render(
      <MarketBudgetCard
        monthLabel="dezembro"
        historyComplete
        onSave={vi.fn()}
        summary={{
          targetCents: c(1000_00), spentCents: c(700_00), remainingCents: c(300_00),
          openListsCents: c(350_00), afterListsCents: c(-50_00), level: 'estourado',
          overdueListsCents: c(20_00), laterListsCents: c(90_00),
        }}
      />,
    );
    expect(screen.getByText(/^Gasto R\$\s*700,00 de R\$\s*1\.000,00/)).toBeInTheDocument();
    expect(screen.getByText(/Sobram R\$\s*300,00/)).toBeInTheDocument();
    expect(screen.getByTestId('orcamento-listas')).toHaveTextContent(/listas deste mês somam R\$\s*350,00; com elas, passa R\$\s*50,00/);
    expect(screen.getByTestId('orcamento-listas-fora')).toHaveTextContent(/R\$\s*20,00 em listas de meses anteriores ainda abertas e R\$\s*90,00 em listas dos próximos meses/);
  });

  it('com lançamentos ainda carregando, não promete sobra', () => {
    render(
      <MarketBudgetCard
        monthLabel="dezembro" historyComplete={false} onSave={vi.fn()}
        summary={{
          targetCents: c(1000_00), spentCents: c(100_00), remainingCents: c(900_00), openListsCents: c(50_00),
          afterListsCents: c(850_00), level: 'ok', overdueListsCents: c(0), laterListsCents: c(0),
        }}
      />,
    );
    expect(screen.getByText(/Gasto já carregado/)).toBeInTheDocument();
    expect(screen.queryByText(/Sobram/)).not.toBeInTheDocument();
    expect(screen.queryByTestId('orcamento-listas')).not.toBeInTheDocument();
  });
});

describe('ShoppingListView — orçamento e onde comprar', () => {
  it('avisa quando a lista faz o mês passar do teto', () => {
    view({ list: list([item('a', 'arroz', 300_00)]), marketBudget: { targetCents: 1000_00, spentCents: 800_00 } });
    expect(screen.getByTestId('lista-orcamento')).toHaveTextContent(/passa R\$\s*100,00 do teto/);
    expect(screen.getByRole('alert')).toBeInTheDocument();
  });

  it('sem orçamento definido não mostra aviso', () => {
    view({ list: list([item('a', 'arroz', 300_00)]) });
    expect(screen.queryByTestId('lista-orcamento')).not.toBeInTheDocument();
  });

  it('mostra a loja mais barata, a divisão entre lojas e o menor preço de cada item', () => {
    view({
      list: list([item('a', 'Arroz', 2100, '2'), item('f', 'Feijão', 850)]),
      observations: [
        obs('arroz', 'Loja A', 2000), obs('arroz', 'Loja B', 2200),
        obs('feijao', 'Loja A', 900), obs('feijao', 'Loja B', 800),
      ],
    });
    const advice = screen.getByTestId('onde-comprar');
    // Tudo na Loja A: 2×20,00 + 9,00 = 49,00; dividido: 40,00 + 8,00 = 48,00
    expect(advice).toHaveTextContent(/Tudo em Loja A: R\$\s*49,00/);
    expect(screen.getByTestId('onde-comprar-dividido')).toHaveTextContent(/Loja A e Loja B: R\$\s*48,00.*economia de R\$\s*1,00/);
    expect(screen.getByText(/Mais barato que você pagou: R\$\s*8,00\/un em Loja B \(14\/12\)/)).toBeInTheDocument();
  });

  it('explica quando ainda não há preço para os itens', () => {
    view({ list: list([item('s', 'sabão', 1000)]), observations: [obs('arroz', 'Loja A', 2000)] });
    expect(screen.getByTestId('onde-comprar')).toHaveTextContent(/Ainda não há preço registrado/);
  });
});

describe('ShoppingListView — preço pago', () => {
  const kg: ShoppingListItem = { ...item('b', 'Banana', 1500, '3'), unit: 'kg', estimatedUnitPriceCents: c(500) };

  it('preço por kg vira o total da linha', async () => {
    const onCheckItem = vi.fn().mockResolvedValue(undefined);
    view({ list: list([kg]), onCheckItem });
    expect(screen.getByText(/estimado: R\$\s*5,00\/kg/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText('Preço por kg'), { target: { value: '5,00' } });
    expect(screen.getByText(/total R\$\s*15,00/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Comprado: Banana' }));
    await waitFor(() => expect(onCheckItem).toHaveBeenCalledWith('b', { checked: true, actualUnitPriceCents: 500, actualTotalCents: 1500 }));
  });

  it('item em gramas pede o total pago', async () => {
    const onCheckItem = vi.fn().mockResolvedValue(undefined);
    view({ list: list([{ ...kg, quantity: '500', unit: 'g' }]), onCheckItem });
    fireEvent.change(screen.getByLabelText('Total pago'), { target: { value: '12,90' } });
    fireEvent.click(screen.getByRole('button', { name: 'Comprado: Banana' }));
    await waitFor(() => expect(onCheckItem).toHaveBeenCalledWith('b', { checked: true, actualTotalCents: 1290 }));
  });

  it('texto que não é preço não marca o item; vazio marca sem preço', async () => {
    const onCheckItem = vi.fn().mockResolvedValue(undefined);
    view({ list: list([kg]), onCheckItem });
    const mark = screen.getByRole('button', { name: 'Comprado: Banana' });
    fireEvent.change(screen.getByLabelText('Preço por kg'), { target: { value: '5 reais' } });
    fireEvent.click(mark);
    expect(screen.getByText('valor inválido')).toBeInTheDocument();
    expect(onCheckItem).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText('Preço por kg'), { target: { value: '' } });
    fireEvent.click(mark);
    await waitFor(() => expect(onCheckItem).toHaveBeenCalledWith('b', { checked: true }));
  });

  it('marcar sem preço não aparece como economia, e a comparação diz quantos têm preço', () => {
    const { unmount } = view({ list: list([{ ...kg, checked: true }]) });
    expect(screen.queryByText(/vs estimado/)).not.toBeInTheDocument();
    unmount();
    view({ list: list([{ ...kg, checked: true }, { ...item('a', 'Arroz', 2000), checked: true, actualTotalCents: c(1800) }]) });
    expect(screen.getByText(/vs estimado \(1 de 2 comprados com preço\)/).parentElement).toHaveTextContent(/−R\$\s*2,00/);
  });
});
