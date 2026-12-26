// Aba Gastos do cartão. Dados fictícios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import CardSpendingPanel from '../cards/CardSpendingPanel';

const card = { id: 'c', name: 'Cartão fictício', closingDay: 29, dueDay: 5 } as unknown as CreditCardWithMetrics;
let n = 0;
const tx = (description: string, category: string, cents: number, date: string, over: Partial<Transaction> = {}): Transaction => ({
  id: `t${n += 1}`, description, category, value_cents: cents as Centavos, date, type: 'saida', cardId: 'c', schemaVersion: 2, ...over,
}) as Transaction;
const transactions = [
  tx('SUPERMERCADO SOL', 'Alimentação', 60_000, '2026-11-02'),
  tx('PADARIA LUA', 'Alimentação', 2_000, '2026-11-03'),
  tx('ESCOLA MAR', 'Educação', 30_000, '2026-11-04'),
  tx('LOJA X', 'Diversos', 8_000, '2026-11-05'),
  tx('SUPERMERCADO SOL', 'Alimentação', 40_000, '2026-10-02'),
  tx('PAGAMENTO', 'Pagamento de Fatura', 40_000, '2026-11-05', { paidInvoiceMonth: '2026-09' }),
  tx('PARCELA 02/03', 'Lazer', 70_000, '2027-01-10'),
];
const show = (props = {}) => render(<CardSpendingPanel card={card} transactions={transactions} todayISO="2026-12-24" {...props} />);
const rows = () => within(screen.getByRole('list', { name: 'Gastos por categoria' })).getAllByRole('listitem').map(li => li.textContent);

describe('CardSpendingPanel', () => {
  it('abre na última fatura com compras, do maior gasto para o menor, comparada com a anterior', () => {
    show();
    expect(screen.getByText('Fatura de dez/26')).toBeInTheDocument();
    expect(screen.getAllByText(/^R\$\s1\.000,00$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/600,00 a mais que nov\/26 \(\+150%\)/)).toBeInTheDocument();
    expect(rows()).toEqual([
      expect.stringMatching(/Mercado.*600,00.*200,00 a mais.*60%/), expect.stringMatching(/Educação.*300,00/),
      expect.stringMatching(/Sem categoria.*80,00/), expect.stringMatching(/Lanches e restaurantes.*20,00/),
    ]);
  });

  it('um toque abre as lojas e os lançamentos da categoria, e volta', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: /Mercado.*1 compra/ }));
    const detail = screen.getByRole('region', { name: 'Gastos em Mercado' });
    expect(within(detail).getByRole('list', { name: 'Lançamentos de Mercado' })).toHaveTextContent('SUPERMERCADO SOL');
    expect(within(detail).getByText(/A categoria gravada em cada compra não muda/)).toBeInTheDocument();
    fireEvent.click(within(detail).getByRole('button', { name: /Fatura de nov\/26/ }));
    expect(within(detail).getAllByText(/^R\$\s400,00$/).length).toBeGreaterThan(0);
    fireEvent.click(within(detail).getByRole('button', { name: 'Todos os gastos' }));
    expect(screen.getByRole('region', { name: 'Gastos do cartão Cartão fictício' })).toBeInTheDocument();
  });

  it('troca de período e mostra as lojas', () => {
    show();
    fireEvent.click(screen.getByRole('button', { name: '12 meses' }));
    expect(screen.getAllByText(/^R\$\s1\.400,00$/).length).toBeGreaterThan(0);
    expect(screen.getByText(/700,00 por fatura, em média/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Lojas' }));
    expect(within(screen.getByRole('list', { name: 'Gastos por loja' })).getAllByRole('listitem')[0]).toHaveTextContent(/Supermercado Sol.*1\.000,00.*2 compras/);
  });

  it('classifica o que está sem categoria sem sair da aba', async () => {
    const onChangeCategory = vi.fn(async () => undefined);
    show({ onChangeCategory, categories: ['Educação', 'Lazer'], transactions: [...transactions, tx('LOJA X', 'Diversos', 1_000, '2026-10-05', { id: 'outra' })] });
    expect(screen.getByText(/ainda sem categoria/)).toHaveTextContent(/80,00 em 1 compra \(8%\)/);
    fireEvent.click(screen.getByRole('button', { name: 'Classificar agora' }));
    fireEvent.click(screen.getByRole('button', { name: /LOJA X.*Trocar categoria/ }));
    const dialog = screen.getByRole('dialog', { name: 'Trocar categoria' });
    const save = within(dialog).getByRole('button', { name: 'Salvar' });
    expect(save).toBeDisabled();
    fireEvent.click(within(dialog).getByRole('radio', { name: 'Lazer' }));
    fireEvent.click(within(dialog).getByRole('checkbox', { name: /a outra compra em Loja X/ }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Salvar em 2 compras' }));
    const sem = transactions.find(t => t.description === 'LOJA X')!;
    expect(onChangeCategory).toHaveBeenCalledWith({ tx: sem, ids: [sem.id, 'outra'], category: 'Lazer', always: false });
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
  });

  it('falha ao gravar mantém a janela aberta e avisa', async () => {
    show({ onChangeCategory: vi.fn(async () => { throw new Error('x'); }), categories: ['Lazer'] });
    fireEvent.click(screen.getByRole('button', { name: 'Classificar agora' }));
    fireEvent.click(screen.getByRole('button', { name: /LOJA X.*Trocar categoria/ }));
    fireEvent.click(screen.getByRole('radio', { name: 'Lazer' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível salvar');
  });

  it('o gráfico de barras tem a média e as linhas de valor em R$', () => {
    show();
    expect(screen.getByText(/Média por fatura/)).toHaveTextContent(/R\$\s700,00/);
    expect(screen.getByTestId('linha-media')).toHaveStyle({ bottom: '70%' });
    // Uma escala no gráfico de barras e outra no ritmo da fatura.
    expect(screen.getAllByText(/^R\$\s500$/)).toHaveLength(2);
  });

  it('fatura aberta é comparada com a anterior até o mesmo dia', () => {
    show({ transactions: [...transactions, tx('SUPERMERCADO SOL', 'Alimentação', 1_000, '2026-12-01')], todayISO: '2026-12-02' });
    expect(screen.getByText(/ainda aberta/)).toBeInTheDocument();
    // No 4º dia a fatura anterior ainda estava zerada: a primeira compra dela foi no 5º.
    expect(screen.getByText(/10,00 a mais que dez\/26 até este dia/)).toBeInTheDocument();
  });

  it('cartão sem compras explica o que fazer', () => {
    show({ transactions: [] });
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma compra lançada neste cartão ainda');
  });
});
