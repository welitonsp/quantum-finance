// Totais em destaque: um lugar só, que acompanha o filtro e a seleção. Dados fictícios.
import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';

vi.mock('../../../hooks/useCategories', () => ({ useCategories: vi.fn(() => ({ categories: [] })) }));
vi.mock('../../../hooks/useAccounts', () => ({ useAccounts: vi.fn(() => ({ accounts: [] })) }));
vi.mock('../../../components/AuditTimeline', () => ({ default: () => null }));
vi.mock('../../../components/TransactionHistoryDrawer', () => ({ default: () => null }));

import TransactionsManager from '../TransactionsManager';
import { calculateTransactionTotalsCents, getMonthLabel, notSummed } from '../transactionGroupUtils';

const tx = (id: string, type: string, value_cents: number, extra: Partial<Transaction> = {}) => ({
  id, type, value_cents, schemaVersion: 2, description: id, category: 'Outros', date: '2026-11-10', ...extra,
}) as unknown as Transaction;

const all = [
  tx('Pix LIA recebido', 'entrada', 14_000, { date: '2026-10-05' }),
  tx('Pix LIA enviado', 'saida', 25_000),
  tx('Pix LIA presente', 'saida', 10_000),
  tx('Salário', 'entrada', 500_000),
  tx('Aluguel', 'saida', 200_000),
];

const renderManager = (transactions: Transaction[], hasMoreTransactions = false) => render(
  <TransactionsManager
    uid="uid-test" transactions={transactions} loading={false} categories={[]}
    onEdit={vi.fn()} onDeleteRequest={vi.fn()} onBatchDelete={vi.fn()} hasMoreTransactions={hasMoreTransactions}
  />,
);
const search = (value: string) =>
  fireEvent.change(screen.getByRole('textbox', { name: 'Pesquisar descrição ou categoria' }), { target: { value } });
const text = (el: HTMLElement) => (el.textContent ?? '').replace(/\u00a0/g, ' ');
const region = (name: string) => screen.getByRole('region', { name });

describe('Movimentações: totais do que foi filtrado', () => {
  it('sem filtro mostra o período; com filtro, os mesmos cartões mostram só o encontrado', () => {
    renderManager(all);
    expect(text(region('Resumo do período'))).toContain('EntradasR$ 5.140,00');
    expect(text(region('Resumo do período'))).toContain('SaídasR$ 2.350,00');

    search('LIA');
    expect(screen.queryByRole('region', { name: 'Resumo do período' })).toBeNull();
    const result = text(region('Resultado do filtro'));
    expect(result).toContain('3 lançamentos de 5 no período');
    expect(result).toContain('EntradasR$ 140,00');
    expect(result).toContain('2,7% das entradas do período');
    expect(result).toContain('SaídasR$ 350,00');
    expect(result).toContain('14,9% das saídas do período');
    expect(result).toContain('Resultadoentradas menos saídas-R$ 210,00');

    search('');
    expect(region('Resumo do período')).toBeInTheDocument();
  });

  it('soma só o que está marcado', () => {
    renderManager(all);
    search('LIA');
    fireEvent.click(screen.getByRole('button', { name: 'Selecionar saídas' }));
    const bar = screen.getByText('2 selecionadas', { selector: 'span' }).closest('.border-b') as HTMLElement;
    expect(text(bar)).toContain('Entradas R$ 0,00 · Saídas R$ 350,00 · Resultado -R$ 350,00');
  });

  it('diz o que a lista mostra e a soma ignora', () => {
    const extra = [
      tx('Reserva', 'transferencia', 30_000),
      tx('PIX CARTAO LOJA', 'saida', 5_000, { source: 'ofx' }),
      tx('Mercado', 'saida', 1_000),
    ];
    expect(notSummed(extra)).toEqual({ transfers: { count: 1, cents: 30_000 }, cardPix: { count: 1 }, invoices: { count: 0, cents: 0 } });
    renderManager(extra);
    const summary = text(region('Resumo do período'));
    expect(summary).toContain('SaídasR$ 10,00');
    expect(summary).toContain('Fora da soma: 1 transferência entre suas contas (R$ 300,00) e 1 linha de Pix pago com o cartão, que já está na fatura.');
  });

  it('ao lado das compras do cartão, o pagamento da fatura não é somado de novo', () => {
    const card = [
      tx('Livro', 'saida', 4_000, { cardId: 'c1' }),
      tx('Pagamento cartão', 'saida', 9_000, { cardId: 'c1', paidInvoiceMonth: '2026-10' }),
      tx('Padaria', 'saida', 1_000),
    ];
    renderManager(card);
    const summary = text(region('Resumo do período'));
    expect(summary).toContain('SaídasR$ 50,00');
    expect(summary).toContain('1 pagamento de fatura (R$ 90,00), porque as compras do cartão já estão na lista');
    // Só com a conta, o pagamento é a saída que houve.
    expect(calculateTransactionTotalsCents(card.slice(1)).totalOutCents).toBe(10_000);
  });

  it('avisa quando ainda há histórico para carregar', () => {
    renderManager(all, true);
    expect(text(region('Resumo do período'))).toContain('Soma só os lançamentos já carregados.');
  });

  it('filtro sem resultado mostra zero; filtro inválido não mostra totais', () => {
    renderManager(all);
    search('inexistente');
    expect(text(region('Resultado do filtro'))).toContain('0 lançamentos de 5 no período');
    fireEvent.click(screen.getByRole('button', { name: 'Filtros avançados' }));
    fireEvent.change(screen.getByLabelText('Valor mínimo'), { target: { value: 'abc' } });
    expect(screen.queryByRole('region', { name: /Resultado do filtro|Resumo do período/ })).toBeNull();
  });

  it('agrupa por mês, com o total de cada mês', () => {
    renderManager(all);
    search('LIA');
    fireEvent.click(screen.getByRole('button', { name: 'Filtros avançados' }));
    fireEvent.change(screen.getByRole('combobox', { name: 'Agrupar movimentações' }), { target: { value: 'month' } });
    const november = screen.getByRole('heading', { name: 'novembro de 2026' }).parentElement as HTMLElement;
    expect(text(november)).toContain('-R$ 350,00');
    const october = screen.getByRole('heading', { name: 'outubro de 2026' }).parentElement as HTMLElement;
    expect(within(october).getByText('1 lançamento')).toBeInTheDocument();
    expect(getMonthLabel('sem-data')).toBe('Sem Data');
  });
});
