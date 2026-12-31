import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import { diversosQueue } from './diversosQueue';
import DiversosReviewQueue from './DiversosReviewQueue';

// Dados fictícios.
vi.mock('../TransactionsManager', () => ({ default: () => <div data-testid="lista" /> }));

import HistoryPage from '../../../components/HistoryPage';

let seq = 0;
const tx = (description: string, cents: number, extra: Partial<Transaction> = {}) => ({
  id: `t${++seq}`,
  description,
  value_cents: cents,
  type: 'saida',
  category: 'Diversos',
  date: '2026-03-10',
  ...extra,
}) as unknown as Transaction;

const categories = ['Alimentação', 'Contas da Casa', 'Família', 'Diversos', 'Salário'].map(name => ({ name }));

describe('diversosQueue', () => {
  it('agrupa por pagador, soma e ordena do maior total para o menor', () => {
    const list = [
      tx('PIX TRANSF FULANA 10/03', 50_000),
      tx('PIX TRANSF FULANA 12/04', 30_000, { date: '2026-04-12' }),
      tx('PADARIA BOM PAO', 2_000),
      tx('LOJA GRANDE 3/10', 120_000),
    ];
    const q = diversosQueue(list);
    expect(q.groups.map(g => [g.ids.length, g.totalCents])).toEqual([[1, 120_000], [2, 80_000], [1, 2_000]]);
    expect(q.groups[1]!.example).toBe('PIX TRANSF FULANA 12/04');
    expect(q.groups[1]!.lastDate).toBe('2026-04-12');
    expect(q.outCents).toBe(202_000);
    expect(q.count).toBe(4);
  });

  it('deixa de fora transferências, excluídos e o que já tem categoria', () => {
    const q = diversosQueue([
      tx('TRANSFERENCIA ENTRE CONTAS', 9_000, { type: 'transferencia' }),
      tx('MERCADO APAGADO', 9_000, { isDeleted: true }),
      tx('MERCADO CERTO', 9_000, { category: 'Alimentação' }),
      tx('SEM CATEGORIA LTDA', 1_000, { category: '' }),
    ]);
    expect(q.groups.map(g => g.example)).toEqual(['SEM CATEGORIA LTDA']);
  });

  it('separa entradas de saídas do mesmo texto', () => {
    const q = diversosQueue([tx('PIX FULANO SILVA', 1_000), tx('PIX FULANO SILVA', 2_000, { type: 'entrada' })]);
    expect(q.groups.map(g => g.direction).sort()).toEqual(['in', 'out']);
    expect(q.outCents).toBe(1_000);
  });

  it('sugere a categoria pelo histórico do mesmo pagador e só se ela existir', () => {
    const list = [
      tx('DA DEMAE CAL 01', 14_000, { category: 'Contas da Casa', date: '2026-01-05' }),
      tx('DA DEMAE CAL 02', 15_000),
      tx('LOJA SEM HISTORICO XYZ', 5_000),
    ];
    const q = diversosQueue(list, { categoryNames: ['Contas da Casa'] });
    const demae = q.groups.find(g => g.example.startsWith('DA DEMAE'))!;
    expect(demae.suggestedCategory).toBe('Contas da Casa');
    expect(q.groups.find(g => g.example.startsWith('LOJA'))!.suggestedCategory).toBeUndefined();
    expect(diversosQueue(list, { categoryNames: ['Família'] }).groups[0]!.suggestedCategory).toBeUndefined();
  });

  it('descrição genérica de banco não vira regra', () => {
    const [group] = diversosQueue([tx('PIX ENVIADO', 1_000)]).groups;
    expect(group!.canCreateRule).toBe(false);
    expect(group!.keyword).toBe('');
    const [named] = diversosQueue([tx('PIX TRANSF CICRANA 05/05', 1_000)]).groups;
    expect(named!.canCreateRule).toBe(true);
    expect(named!.keyword).toBe('pix transf cicrana');
  });
});

const openQueue = () => fireEvent.click(screen.getByRole('button', { name: 'Abrir Revisar Diversos' }));

describe('DiversosReviewQueue', () => {
  it('não aparece quando nada está em Diversos', () => {
    render(<DiversosReviewQueue transactions={[tx('MERCADO', 100, { category: 'Alimentação' })]} categories={categories} onApply={vi.fn()} />);
    expect(screen.queryByTestId('diversos-review-queue')).not.toBeInTheDocument();
  });

  it('aplica a categoria escolhida ao grupo e mostra como desfazer', async () => {
    const list = [tx('PIX TRANSF BELTRANA 1', 40_000), tx('PIX TRANSF BELTRANA 2', 10_000), tx('OUTRA LOJA', 100)];
    const onApply = vi.fn().mockResolvedValue({ ruleCreated: true });
    const onUndo = vi.fn().mockResolvedValue(undefined);
    render(<DiversosReviewQueue transactions={list} categories={categories} onApply={onApply} onUndo={onUndo} />);
    openQueue();

    const [first] = screen.getAllByTestId('diversos-group');
    expect(within(first!).getByText('2 lançamentos · último em 10/03/2026')).toBeInTheDocument();
    const apply = within(first!).getByRole('button', { name: /Aplicar/ });
    expect(apply).toBeDisabled();
    fireEvent.change(within(first!).getByLabelText(/Categoria para/), { target: { value: 'Família' } });
    await act(async () => { fireEvent.click(apply); });

    expect(onApply).toHaveBeenCalledTimes(1);
    const [group, category] = onApply.mock.calls[0]!;
    expect(category).toBe('Família');
    expect(group.ids).toEqual([list[0]!.id, list[1]!.id]);
    expect(screen.getByRole('status')).toHaveTextContent('2 lançamentos foram para Família, e os próximos também vão.');

    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Desfazer/ })); });
    expect(onUndo).toHaveBeenCalledWith(group, 'Família', true);
    expect(screen.getByRole('status')).toHaveTextContent('voltou para Diversos');
  });

  it('não oferece "Pagamento de Fatura" para uma entrada', () => {
    render(
      <DiversosReviewQueue
        transactions={[tx('PIX RECEBIDO FULANO', 100, { type: 'entrada' })]}
        categories={[{ name: 'Pagamento de Fatura' }, { name: 'Salário' }]}
        onApply={vi.fn()}
      />,
    );
    openQueue();
    const options = within(screen.getByLabelText(/Categoria para/)).getAllByRole('option').map(o => o.textContent);
    expect(options).toEqual(['Escolha a categoria', 'Salário']);
  });

  it('mostra um aviso quando a mudança falha', async () => {
    const onApply = vi.fn().mockRejectedValue(new Error('rede'));
    render(<DiversosReviewQueue transactions={[tx('LOJA FALHA', 100)]} categories={categories} onApply={onApply} />);
    openQueue();
    fireEvent.change(screen.getByLabelText(/Categoria para/), { target: { value: 'Alimentação' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Aplicar/ })); });
    expect(screen.getByRole('alert')).toHaveTextContent('Nada foi alterado');
  });

  it('entra recolhida, com a quantidade, e abre e fecha com um toque', () => {
    render(<DiversosReviewQueue transactions={[tx('LOJA ABACATE', 1_000)]} categories={categories} onApply={vi.fn()} />);
    expect(screen.getByRole('region', { name: 'Revisar Diversos' })).toHaveTextContent('1 lançamento de 1 pagador');
    expect(screen.queryByTestId('diversos-group')).not.toBeInTheDocument();
    openQueue();
    expect(screen.getByTestId('diversos-group')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Recolher Revisar Diversos' }));
    expect(screen.queryByTestId('diversos-group')).not.toBeInTheDocument();
  });

  it('mostra 3 pagadores e carrega mais sob pedido', () => {
    const list = Array.from({ length: 6 }, (_, i) => tx(`LOJA NUMERO ${'ABCDEF'[i]}`, 1_000 * (i + 1)));
    render(<DiversosReviewQueue transactions={list} categories={categories} onApply={vi.fn()} />);
    openQueue();
    expect(screen.getAllByTestId('diversos-group')).toHaveLength(3);
    fireEvent.click(screen.getByRole('button', { name: 'Mostrar mais 3 de 3 pagadores' }));
    expect(screen.getAllByTestId('diversos-group')).toHaveLength(6);
  });
});

describe('HistoryPage — Revisar Diversos', () => {
  const list = [tx('PIX TRANSF ZEZINHA 1', 30_000), tx('PIX TRANSF ZEZINHA 2', 20_000)];

  function renderPage(extra: Partial<Parameters<typeof HistoryPage>[0]> = {}) {
    const onBulkUpdate = vi.fn().mockResolvedValue(undefined);
    const onAddRule = vi.fn().mockResolvedValue(undefined);
    const onRemoveRule = vi.fn().mockResolvedValue(undefined);
    const utils = render(
      <HistoryPage
        transactions={list}
        allTransactions={list}
        loading={false}
        onEdit={vi.fn()}
        onDeleteRequest={vi.fn()}
        onBatchDelete={vi.fn()}
        onBulkUpdate={onBulkUpdate}
        onAddRule={onAddRule}
        onRemoveRule={onRemoveRule}
        categories={categories as never}
        {...extra}
      />,
    );
    openQueue();
    return { ...utils, onBulkUpdate, onAddRule, onRemoveRule };
  }

  async function applyFamilia() {
    fireEvent.change(screen.getByLabelText(/Categoria para/), { target: { value: 'Família' } });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Aplicar/ })); });
  }

  it('muda os lançamentos do pagador e cria a regra', async () => {
    const { onBulkUpdate, onAddRule } = renderPage();
    await applyFamilia();
    expect(onBulkUpdate).toHaveBeenCalledWith([list[0]!.id, list[1]!.id], { category: 'Família' });
    expect(onAddRule).toHaveBeenCalledWith('pix transf zezinha', 'Família');
  });

  it('não grava regra repetida', async () => {
    const { onAddRule } = renderPage({ categoryRules: [{ id: 'r1', keyword: 'pix transf zezinha', category: 'Outros' }] });
    await applyFamilia();
    expect(onAddRule).not.toHaveBeenCalled();
    expect(screen.getByRole('status')).toHaveTextContent('para Família.');
  });

  it('desfazer volta para Diversos só o que não mudou depois, e tira a regra criada', async () => {
    const { onBulkUpdate, onRemoveRule, rerender } = renderPage();
    await applyFamilia();
    // O segundo recebeu outra categoria depois: fica como está.
    const after = list.map((tx, i) => ({ ...tx, category: i === 0 ? 'Família' : i === 1 ? 'Lazer' : tx.category }));
    rerender(
      <HistoryPage
        transactions={after}
        allTransactions={after}
        loading={false}
        onEdit={vi.fn()}
        onDeleteRequest={vi.fn()}
        onBatchDelete={vi.fn()}
        onBulkUpdate={onBulkUpdate}
        onAddRule={vi.fn()}
        onRemoveRule={onRemoveRule}
        categoryRules={[{ id: 'r9', keyword: 'pix transf zezinha', category: 'Família' }]}
        categories={categories as never}
      />,
    );
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: /Desfazer/ })); });
    await waitFor(() => expect(onRemoveRule).toHaveBeenCalledWith('r9'));
    expect(onBulkUpdate).toHaveBeenLastCalledWith([list[0]!.id], { category: 'Diversos' });
  });
});
