// Tela do cartão: faturas por mês, compras e pagamento a partir da fatura. Dados fictícios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { ReactNode } from 'react';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
vi.mock('recharts', async (importOriginal) => {
  const original = await importOriginal<typeof import('recharts')>();
  return { ...original, ResponsiveContainer: ({ children }: { children: ReactNode }) => <div>{children}</div> };
});

import CardStatementPanel from '../cards/CardStatementPanel';

const card = {
  id: 'card-1', name: 'PERSONALITE', limit: 1_000_000, closingDay: 29, dueDay: 10, color: '#6366f1', active: true,
  metrics: {
    invoicePaymentOptions: [{ competencia: '2026-11', netCents: 15_000, status: 'open', closingDateISO: '2026-12-29', dueDateISO: '2027-01-10' }],
    futureInvoices: [], committedFutureCents: 0,
  },
} as unknown as CreditCardWithMetrics;

const tx = (id: string, over: Partial<Transaction>): Transaction => ({
  id, description: `Compra ${id}`, value_cents: 10_000 as Centavos, schemaVersion: 2,
  type: 'saida', category: 'Mercado', date: '2026-12-01', cardId: 'card-1', ...over,
}) as Transaction;

const transactions = [
  tx('mercado', { description: 'Supermercado', date: '2026-12-10' }),
  tx('farmacia', { description: 'Farmácia', date: '2026-11-30', value_cents: 5_000 as Centavos, category: 'Saúde' }),
  tx('antiga', { description: 'Posto', date: '2026-10-30' }),
  tx('pagamento', { description: 'FATURA PAGA', date: '2026-12-01', accountId: 'acc', paidInvoiceMonth: '2026-10' }),
];

describe('CardStatementPanel', () => {
  it('abre na fatura aberta com as compras dela e o total', () => {
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} />);
    const fatura = screen.getByRole('region', { name: 'Fatura de jan/2027' });
    const compras = within(fatura).getByRole('list', { name: 'Compras desta fatura' });
    expect(within(compras).getAllByRole('listitem').map(li => li.textContent)).toEqual([
      expect.stringContaining('Supermercado'),
      expect.stringContaining('Farmácia'),
    ]);
    expect(within(fatura).getByText('Aberta')).toBeInTheDocument();
    expect(within(fatura).getByText(/vence 10\/01\/2027/)).toBeInTheDocument();
  });

  it('mostra a fatura paga com o pagamento ligado a ela', () => {
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de dez\/2026/ }));
    const fatura = screen.getByRole('region', { name: 'Fatura de dez/2026' });
    expect(within(fatura).getByText('Paga')).toBeInTheDocument();
    expect(within(within(fatura).getByRole('list', { name: 'Pagamentos desta fatura' })).getByText(/FATURA PAGA/)).toBeInTheDocument();
  });

  it('fatura paga sem compras lançadas avisa que o pagamento conta como gasto', () => {
    const soPagamento = [tx('pag', { description: 'FATURA PAGA', date: '2026-07-31', accountId: 'acc', paidInvoiceMonth: '2026-06' })];
    render(<CardStatementPanel card={card} transactions={soPagamento} todayISO="2026-12-19" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de ago\/2026/ }));
    const fatura = screen.getByRole('region', { name: 'Fatura de ago/2026' });
    expect(within(fatura).getByText(/As compras desta fatura não estão no Quantum/)).toBeInTheDocument();
  });

  it('fatura com compras não mostra o aviso de fatura sem detalhe', () => {
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de dez\/2026/ }));
    expect(screen.queryByText(/As compras desta fatura não estão no Quantum/)).not.toBeInTheDocument();
  });

  it('pagar a partir da fatura informa qual fatura', () => {
    const onPay = vi.fn();
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} onPay={onPay} />);
    fireEvent.click(screen.getByRole('button', { name: 'Pagar fatura de jan/2027' }));
    expect(onPay).toHaveBeenCalledWith('2026-11');
  });

  it('cartão sem lançamentos explica que as faturas aparecem depois', () => {
    render(<CardStatementPanel card={card} transactions={[]} todayISO="2026-12-19" onClose={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('Nenhuma compra ou pagamento ligado a este cartão ainda');
  });
});

describe('CardStatementPanel — gráficos', () => {
  it('mostra o gráfico das faturas com resumo em texto', () => {
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} />);
    expect(screen.getByRole('img', { name: /^Fatura x valor pago/ })).toHaveAccessibleName(/dez\/26: compras R\$\s?100,00, pago R\$\s?100,00/);
  });
});

describe('Limite e datas (gestão do cartão)', () => {
  const cardWithLimit = {
    ...card,
    metrics: { ...card.metrics, limitCents: 1_000_000, openTotalCents: 950_000, closedDueDateISO: null },
  } as unknown as CreditCardWithMetrics;

  it('limite usado em vermelho acima de 90%, datas e melhor dia', () => {
    render(<CardStatementPanel card={cardWithLimit} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} />);
    const faixa = screen.getByRole('group', { name: 'Limite e datas do cartão' });
    expect(within(faixa).getByText('95%')).toBeInTheDocument();
    expect(within(faixa).getByText('Uso alto')).toBeInTheDocument();
    expect(within(faixa).getByText(/em 10 dias/)).toBeInTheDocument();
    expect(within(faixa).getByText('Dia 29')).toBeInTheDocument();
    expect(within(faixa).getByText(/só vence em 10\/02\/2027/)).toBeInTheDocument();
  });

  it('cartão sem compras: a faixa de limite e datas aparece mesmo assim', () => {
    render(<CardStatementPanel card={cardWithLimit} transactions={[]} todayISO="2026-12-19" onClose={vi.fn()} />);
    expect(screen.getByRole('group', { name: 'Limite e datas do cartão' })).toBeInTheDocument();
  });
});

describe('Atalho para os gastos', () => {
  it('a análise fica na aba Gastos; a fatura só leva até ela', () => {
    const onOpenSpending = vi.fn();
    render(<CardStatementPanel card={card} transactions={transactions} todayISO="2026-12-19" onClose={vi.fn()} onOpenSpending={onOpenSpending} />);
    fireEvent.click(screen.getByRole('button', { name: 'Ver para onde foi o dinheiro' }));
    expect(onOpenSpending).toHaveBeenCalledOnce();
  });
});

describe('Ligar pagamento já gravado', () => {
  const soltos = [
    tx('compra', { description: 'Mercado', date: '2026-10-10' }),
    tx('solto', { description: 'ITAU BLACK 0000', date: '2026-11-10', accountId: 'acc', cardId: undefined as unknown as string }),
  ];

  it('oferece o pagamento com o valor da fatura e liga com um toque', async () => {
    const onLinkPayment = vi.fn(async () => undefined);
    render(<CardStatementPanel card={card} transactions={soltos} todayISO="2026-12-19" onClose={vi.fn()} onLinkPayment={onLinkPayment} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de nov\/2026/ }));
    const botao = screen.getByRole('button', { name: /Ligar o pagamento ITAU BLACK 0000 de 10\/11\/2026/ });
    fireEvent.click(botao);
    await waitFor(() => expect(onLinkPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 'solto' }), '2026-09'));
    await waitFor(() => expect(botao).toBeEnabled());
  });

  it('sem a ação, a tela segue só de leitura', () => {
    render(<CardStatementPanel card={card} transactions={soltos} todayISO="2026-12-19" onClose={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de nov\/2026/ }));
    expect(screen.queryByRole('button', { name: /Ligar o pagamento/ })).not.toBeInTheDocument();
  });
});

describe('Tirar pagamento da fatura', () => {
  it('pagamento do extrato da conta pode ser tirado da fatura com um toque', async () => {
    const onUnlinkPayment = vi.fn(async () => undefined);
    const doExtrato = transactions.map(t => (t.id === 'pagamento' ? { ...t, source: 'ofx' } as Transaction : t));
    render(<CardStatementPanel card={card} transactions={doExtrato} todayISO="2026-12-19" onClose={vi.fn()} onUnlinkPayment={onUnlinkPayment} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de dez\/2026/ }));
    const pagamentos = screen.getByRole('list', { name: 'Pagamentos desta fatura' });
    expect(within(pagamentos).getByText(/pelo extrato da conta/)).toBeInTheDocument();
    fireEvent.click(within(pagamentos).getByRole('button', { name: /Tirar o pagamento FATURA PAGA de 01\/12\/2026/ }));
    await waitFor(() => expect(onUnlinkPayment).toHaveBeenCalledWith(expect.objectContaining({ id: 'pagamento' })));
  });

  it('pagamento registrado no app não oferece tirar (é excluído pelo lançamento)', () => {
    const manual = transactions.map(t => (t.id === 'pagamento' ? { ...t, source: 'manual' } as Transaction : t));
    render(<CardStatementPanel card={card} transactions={manual} todayISO="2026-12-19" onClose={vi.fn()} onUnlinkPayment={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: /Fatura de dez\/2026/ }));
    expect(screen.queryByRole('button', { name: /Tirar o pagamento/ })).not.toBeInTheDocument();
  });
});
