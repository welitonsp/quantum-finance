// Movimentações começa no mês do topo, e o filtro da lista só procura nesse mês.
// Relato de 16/12: "digitei 250,00 e não trouxe os lançamentos". Os lançamentos
// de R$ 250,00 estavam em outros meses. A tela agora avisa quantos o mesmo filtro
// acha fora do mês e oferece procurar em todos os meses. Dados fictícios.
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));
vi.mock('../../../shared/services/transactionRepo', () => ({ transactionRepo: { getTransactions: vi.fn() } }));
vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

import HistoryPage from '../../../components/HistoryPage';

const tx = (id: string, date: string, cents: number, over: Partial<Transaction> = {}): Transaction => ({
  id, date, description: `Lançamento ${id}`, value_cents: cents as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Outros', ...over,
}) as Transaction;

// Dezembro (mês do topo): nada de R$ 250,00.
const dez = [tx('dez-a', '2026-12-02', 4_990), tx('dez-b', '2026-12-03', 120_000)];
// Outros meses carregados: três de R$ 250,00 (uma entrada) e um de R$ 80,00.
const outros = [
  tx('out-250', '2026-10-05', 25_000),
  tx('set-250', '2026-09-10', -25_000),
  tx('ago-250', '2026-08-15', 25_000, { type: 'entrada' }),
  tx('ago-80', '2026-08-20', 8_000),
];
const all = [...dez, ...outros];

function renderPage() {
  render(
    <HistoryPage
      transactions={dez}
      allTransactions={all}
      currentMonth={12}
      currentYear={2026}
      loading={false}
      onEdit={vi.fn()}
      onDeleteRequest={vi.fn()}
      onBatchDelete={vi.fn().mockResolvedValue(undefined)}
      categories={[]}
    />,
  );
}

async function typeValue(field: 'Valor mínimo' | 'Valor máximo', value: string) {
  if (!screen.queryByLabelText(field)) fireEvent.click(screen.getByRole('button', { name: 'Filtros avançados' }));
  fireEvent.change(screen.getByLabelText(field), { target: { value } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}

// Linhas que saem da lista ficam um instante no DOM (animação de saída); o
// contador dos totais é a referência de quantos o filtro achou.
const resultCount = (n: number) => within(screen.getByRole('region', { name: /^(Resumo do período|Resultado do filtro)$/ })).getByText((_, el) =>
  el?.tagName === 'SPAN' && el.textContent === `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`);
const shownIds = () => all.map(t => t.id).filter(id => screen.queryByText(`Lançamento ${id}`));

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  // Os lançamentos são de 2026: "agosto" na busca precisa significar agosto de 2026.
  vi.setSystemTime(new Date(2026, 11, 15, 12));
});
afterEach(() => {
  vi.useRealTimers();
});

describe('Movimentações — filtro por valor fora do mês do topo', () => {
  it('250,00 no mínimo e no máximo: avisa que há 3 em outros meses', async () => {
    renderPage();
    await typeValue('Valor mínimo', '250,00');
    await typeValue('Valor máximo', '250,00');
    await waitFor(() => expect(shownIds()).toEqual([]));
    const aviso = screen.getByText(/Nada encontrado em dezembro de 2026/);
    expect(aviso).toHaveTextContent('Há 3 lançamentos com este filtro em outros meses.');
  });

  it('"Procurar em todos os meses" mostra os lançamentos de R$ 250,00, entrada e saída', async () => {
    renderPage();
    await typeValue('Valor mínimo', '250,00');
    await typeValue('Valor máximo', 'R$ 250,00');
    fireEvent.click(screen.getByRole('button', { name: 'Procurar em todos os meses' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    expect(screen.getByRole('button', { name: 'Tudo' })).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => expect(shownIds().sort()).toEqual(['ago-250', 'out-250', 'set-250']));
    expect(screen.queryByRole('button', { name: 'Procurar em todos os meses' })).not.toBeInTheDocument();
  });

  it('com resultados no mês, diz que mostra só o mês e conta os de fora', async () => {
    renderPage();
    await typeValue('Valor mínimo', '250');
    expect(resultCount(1)).toBeInTheDocument();
    expect(screen.getByText('Lançamento dez-b')).toBeInTheDocument();
    const status = screen.getByText(/Mostrando só dezembro de 2026/);
    expect(status).toHaveTextContent('Há 3 lançamentos com este filtro em outros meses.');
  });

  it('um só lançamento fora do mês fica no singular', async () => {
    renderPage();
    await typeValue('Valor mínimo', '80');
    await typeValue('Valor máximo', '80,00');
    expect(screen.getByText(/Há 1 lançamento com este filtro em outros meses\./)).toBeInTheDocument();
  });

  it('sem filtro, ou sem nada fora do mês, não mostra aviso', async () => {
    renderPage();
    expect(screen.queryByRole('button', { name: 'Procurar em todos os meses' })).not.toBeInTheDocument();
    await typeValue('Valor mínimo', '1.200,00');
    expect(resultCount(1)).toBeInTheDocument();
    expect(screen.getByText('Lançamento dez-b')).toBeInTheDocument();
    expect(screen.queryByText(/em outros meses/)).not.toBeInTheDocument();
  });

  it('o aviso fica junto da lista, como status', async () => {
    renderPage();
    await typeValue('Valor mínimo', '250,00');
    await typeValue('Valor máximo', '250,00');
    const status = screen.getAllByRole('status').find(el => /outros meses/.test(el.textContent ?? ''))!;
    expect(within(status).getByRole('button', { name: 'Procurar em todos os meses' })).toBeInTheDocument();
  });
});

// MOV03 lote 1: a caixa de busca entende valores, faixas, comparações e meses.
async function typeSearch(value: string) {
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value } });
  await act(async () => { await vi.advanceTimersByTimeAsync(400); });
}

describe('Movimentações — busca por valor na caixa de pesquisa', () => {
  it('"250,00" na busca acha os lançamentos de R$ 250,00 em todos os meses', async () => {
    renderPage();
    await typeSearch('250,00');
    await waitFor(() => expect(shownIds()).toEqual([]));
    expect(screen.getByText(/Nada encontrado em dezembro de 2026/))
      .toHaveTextContent('Há 3 lançamentos com este filtro em outros meses.');
    fireEvent.click(screen.getByRole('button', { name: 'Procurar em todos os meses' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(400); });
    await waitFor(() => expect(shownIds().sort()).toEqual(['ago-250', 'out-250', 'set-250']));
  });

  it('">1000" acha só o lançamento acima de mil reais', async () => {
    renderPage();
    await typeSearch('>1000');
    expect(resultCount(1)).toBeInTheDocument();
    expect(screen.getByText('Lançamento dez-b')).toBeInTheDocument();
  });

  it('"agosto 250" procura em agosto e aponta o lançamento fora do mês do topo', async () => {
    renderPage();
    await typeSearch('agosto 250');
    expect(screen.getByText(/Nada encontrado em dezembro de 2026/))
      .toHaveTextContent('Há 1 lançamento com este filtro em outros meses.');
  });

  it('valor mal digitado mostra o aviso e não esconde a causa', async () => {
    renderPage();
    await typeSearch('>abc');
    expect(screen.getByRole('alert')).toHaveTextContent('Confira o valor. Use 93,56 ou 1.234,56.');
    expect(screen.queryByText(/em outros meses/)).not.toBeInTheDocument();
  });

  it('mínimo maior que o máximo nos filtros avançados mostra o aviso', async () => {
    renderPage();
    await typeValue('Valor mínimo', '500,00');
    await typeValue('Valor máximo', '100,00');
    expect(screen.getByRole('alert')).toHaveTextContent('O valor mínimo supera o máximo.');
    expect(screen.getByRole('button', { name: 'Exportar CSV' })).toBeDisabled();
  });

  it('a caixa de busca explica o que aceita para leitores de tela', () => {
    renderPage();
    const input = screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' });
    expect(input).toHaveAccessibleDescription(/valor exato como 250,00/);
  });
});

describe('Movimentações — quem usou o cartão em qualquer período', () => {
  it('a compra do SMS mantém o nome quando a fatura que o informa está fora do período', async () => {
    const fatura = tx('fatura', '2025-11-10', 1_000, { cardId: 'c1', cardFinal: '1111', cardHolder: 'FULANA DE TAL' });
    const sms = tx('sms', '2026-12-02', 2_000, { cardId: 'c1', cardFinal: '1111' });
    render(
      <HistoryPage
        transactions={[sms]} allTransactions={[sms, tx('outra', '2026-12-03', 3_000), fatura]} currentMonth={12} currentYear={2026}
        loading={false} onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn().mockResolvedValue(undefined)} categories={[]}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Ano inteiro' }));
    await waitFor(() => expect(resultCount(2)).toBeInTheDocument());
    fireEvent.change(screen.getByLabelText('Quem usou o cartão'), { target: { value: 'fulana de tal' } });
    await waitFor(() => expect(resultCount(1)).toBeInTheDocument());
  });
});
