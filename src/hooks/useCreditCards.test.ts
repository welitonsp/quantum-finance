import { fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    cards: [] as CreditCard[], loading: false, readyForEstimates: true,
    addCard: async () => undefined, updateCard: async () => undefined, removeCard: async () => undefined,
  },
}));
vi.mock('./supabase/useCreditCardsSupabase', () => ({ useCreditCardStoreSupabase: () => store }));

const { mockRegisterTransaction } = vi.hoisted(() => ({ mockRegisterTransaction: vi.fn() }));
// A tela do cartão também lê os orçamentos; aqui eles não importam.
vi.mock('./useBudgets', () => ({
  useBudgets: () => ({ budgets: [], insights: [], loading: false, addBudget: async () => undefined, removeBudget: async () => undefined, updateBudget: async () => undefined }),
}));
vi.mock('../shared/services/transactionRepo', () => ({
  transactionRepo: { createManualTransactionWithHistory: mockRegisterTransaction },
}));

import { createElement } from 'react';
import CreditCardManager from '../features/transactions/CreditCardManager';
import { useCreditCards } from './useCreditCards';
import { buildForecastEvents } from '../features/simulation/forecastMonteCarlo';
import type { Account, CreditCard, Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

function cardInput(limit: string) {
  return {
    name:       'Nubank Platinum',
    limit,
    closingDay: 5,
    dueDay:     15,
    color:      '#00E68A',
    active:     true,
  };
}

/** Cartões já gravados, na forma que o armazenamento entrega (limite em centavos). */
function withCards(...cards: Array<{ id: string } & Record<string, unknown>>) {
  store.cards = cards as unknown as CreditCard[];
}

describe('useCreditCards - limite em centavos', () => {
  beforeEach(() => withCards());

  it('lê o limite em centavos sem multiplicar por 100', async () => {
    withCards({ id: 'card-1', name: 'Visa', limit: 123456, closingDay: 5, dueDay: 15, color: '#00E68A', active: true });
    const { result, unmount } = renderHook(() => useCreditCards('uid-1'));

    await waitFor(() => expect(result.current.cards).toHaveLength(1));
    expect(result.current.cards[0]?.limit).toBe(123456);
    expect(result.current.cards[0]?.metrics.limitVal).toBe(1234.56);
    expect(result.current.cards[0]?.metrics.disponivel).toBe(1234.56);

    unmount();
  });

  it('calcCardMetrics alertLevel critical quando compromisso >= 90%', async () => {
    withCards({ id: 'card-x', name: 'Card Quase Cheio', limit: 10000, closingDay: 1, dueDay: 15, color: '#ff0000', active: true });

    const { result, unmount } = renderHook(() => useCreditCards('uid-1', [{
      id: 'tx-1', cardId: 'card-x', type: 'saida', value_cents: 9500,
      date: new Date().toISOString().slice(0, 10),
    } as never]));

    await waitFor(() => expect(result.current.cards).toHaveLength(1));
    expect(result.current.cards[0]?.metrics.alertLevel).toBe('critical');

    unmount();
  });

  it('calcula fatura e limite só com cobranças e pagamentos ativos', () => {
    const cardId = 'card-1';
    withCards({ id: cardId, ...cardInput('100'), limit: 10000, closingDay: 1 });
    const today = new Date().toLocaleDateString('sv-SE');
    const charge = { id: 'compra', cardId, type: 'saida', date: '', createdAt: today, value_cents: 6000 } as Transaction;
    const payment = { ...charge, id: 'pagamento', value_cents: 1000, paidInvoiceMonth: today.slice(0, 7) } as Transaction;
    const charges = [
      charge,
      { ...charge, id: 'excluida-firebase', isDeleted: true },
      { ...charge, id: 'excluida-supabase', deletedAt: `${today}T10:00:00.000Z` },
    ];
    const { result, rerender } = renderHook(({ transactions }) => useCreditCards('uid-1', transactions), {
      initialProps: { transactions: [...charges, payment] },
    });

    expect(result.current.totalFaturaCents).toBe(5000);
    expect(result.current.cards[0]?.metrics).toMatchObject({ faturaCents: 5000, effectiveAvailableCents: 5000 });

    for (const inactivePayment of [
      { ...payment, isDeleted: true },
      { ...payment, deletedAt: `${today}T10:00:00.000Z` },
    ]) {
      rerender({ transactions: [...charges, inactivePayment] });
      expect(result.current.totalFaturaCents).toBe(6000);
      expect(result.current.cards[0]?.metrics).toMatchObject({ faturaCents: 6000, effectiveAvailableCents: 4000 });

      // A restauração deve contar o pagamento uma única vez.
      rerender({ transactions: [...charges, payment] });
      expect(result.current.totalFaturaCents).toBe(5000);
      expect(result.current.cards[0]?.metrics).toMatchObject({ faturaCents: 5000, effectiveAvailableCents: 5000 });
    }
  });

  it('calcCardMetrics alertLevel warning quando compromisso 70-89%', async () => {
    withCards({ id: 'card-y', name: 'Card Médio', limit: 10000, closingDay: 1, dueDay: 15, color: '#ff0000', active: true });

    const { result, unmount } = renderHook(() => useCreditCards('uid-1', [{
      id: 'tx-2', cardId: 'card-y', type: 'saida', value_cents: 7500,
      date: new Date().toISOString().slice(0, 10),
    } as never]));

    await waitFor(() => expect(result.current.cards).toHaveLength(1));
    expect(result.current.cards[0]?.metrics.alertLevel).toBe('warning');

    unmount();
  });

  it('regressão: closingDay == dia atual não silencia alerta (mistura UTC/local)', async () => {
    // Reproduz o bug original: closingDay igual ao dia de hoje fazia a transação cair
    // fora da janela de fatura porque new Date("YYYY-MM-DD") é meia-noite UTC enquanto
    // new Date(ano, mês, dia) é meia-noite local — em UTC-3 a diferença é 3 h e a
    // transação ficava antes de inicioFatura. O fix usa comparação de strings YYYY-MM-DD.
    const now       = new Date();
    const diaHoje   = now.getDate();
    const todayLocal = [
      now.getFullYear(),
      String(now.getMonth() + 1).padStart(2, '0'),
      String(diaHoje).padStart(2, '0'),
    ].join('-');

    withCards({ id: 'card-reg', name: 'Card Regressão', limit: 10000, closingDay: diaHoje, dueDay: 15, color: '#ff0000', active: true });

    const { result, unmount } = renderHook(() => useCreditCards('uid-1', [{
      id: 'tx-reg', cardId: 'card-reg', type: 'saida', value_cents: 9500,
      date: todayLocal,
    } as never]));

    await waitFor(() => expect(result.current.cards).toHaveLength(1));
    // compromisso = 9500 centavos / 10000 centavos = 95 % → critical
    // antes do fix retornava 'safe' em ambientes UTC-3
    expect(result.current.cards[0]?.metrics.alertLevel).toBe('critical');

    unmount();
  });

  it('regressão: fechamento 31 em 1º de março não zera a fatura nem ignora o pagamento', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2027, 2, 1, 12, 0, 0)); // 01/03/2027, horário local
    try {
      withCards({ id: 'card-31', name: 'Card 31', limit: 100000, closingDay: 31, dueDay: 10, color: '#ff0000', active: true });

      const { result, unmount } = renderHook(() => useCreditCards('uid-1', [
        // Fecha 28/02: esta é da fatura anterior (fev/27 rotulada 2027-01)
        { id: 'antes', cardId: 'card-31', type: 'saida', value_cents: 1000, date: '2027-02-27' },
        // Fatura atual: 28/02 a 30/03
        { id: 'a', cardId: 'card-31', type: 'saida', value_cents: 20000, date: '2027-02-28' },
        { id: 'b', cardId: 'card-31', type: 'saida', value_cents: 30000, date: '2027-03-01' },
        { id: 'pg', cardId: 'card-31', type: 'saida', value_cents: 10000, date: '2027-03-01', paidInvoiceMonth: '2027-02' },
      ] as never));

      await waitFor(() => expect(result.current.cards).toHaveLength(1));
      // 200,00 + 300,00 − 100,00 de pagamento = 400,00
      expect(result.current.cards[0]?.metrics.faturaCents).toBe(40000);
      unmount();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('registrar pagamento com fatura escolhida', () => {
  const current = { id: 'dez', description: 'Loja fictícia', cardId: 'c1', type: 'saida', value_cents: 5000, date: '2026-12-07' } as Transaction;
  const previous = { ...current, id: 'nov', value_cents: 20000, date: '2026-11-20' } as Transaction;
  const account = { id: 'a1', type: 'corrente', name: 'Conta teste' } as Account;

  beforeEach(() => {
    vi.setSystemTime(new Date(2026, 11, 20, 12));
    mockRegisterTransaction.mockReset().mockResolvedValue('payment');
    withCards({ id: 'c1', ...cardInput('1000'), limit: 100000 });
  });

  afterEach(() => vi.useRealTimers());

  it.each([
    [2027, 28],
    [2028, 29],
  ])('distingue a fatura fechada no último dia de fevereiro (%i) da fatura aberta', (year, day) => {
    vi.setSystemTime(new Date(year, 1, day, 12));
    withCards({ id: 'c1', ...cardInput('1000'), limit: 100000, dueDay: 31 });
    const transactions = [
      { ...previous, date: `${year}-01-20` },
      { ...current, date: `${year}-02-20` },
    ];
    const props = { uid: 'uid-1', historyCoverage: 'complete' as const, transactions, accounts: [account] };
    const { rerender } = render(createElement(CreditCardManager, props));

    expect(screen.getByTestId('fatura-fechada')).toHaveTextContent(new RegExp(`Fatura fechada.*vence ${day}/02`));
    expect(screen.getByTestId('fatura-atual')).toHaveTextContent('aberta, vence 31/03');
    expect(screen.queryByText(/^Vence em /)).not.toBeInTheDocument();

    rerender(createElement(CreditCardManager, { ...props, historyCoverage: 'partial' }));
    expect(screen.queryByTestId('fatura-atual')).not.toBeInTheDocument();
    expect(screen.queryByTestId('fatura-fechada')).not.toBeInTheDocument();
  });

  it('projeção não antecipa a fatura aberta para o vencimento da fechada', () => {
    vi.setSystemTime(new Date(2027, 1, 28, 12));
    withCards({ id: 'c1', ...cardInput('1000'), limit: 100000, dueDay: 31 });
    const { result } = renderHook(() => useCreditCards('uid-1', [
      { ...previous, date: '2027-01-20' },
      { ...current, date: '2027-02-20' },
    ]));
    expect(result.current.cards[0]?.metrics.invoicePaymentOptions).toEqual([
      expect.objectContaining({ status: 'open', dueDateISO: '2027-03-31', netCents: 5000 }),
      expect.objectContaining({ status: 'closed', dueDateISO: '2027-02-28', netCents: 20000 }),
    ]);
    // A aberta vence daqui a 31 dias, fora da janela. A fechada vence hoje e ainda vai sair da conta.
    expect(buildForecastEvents([], result.current.cards)).toEqual([{ day: 0, amount: -200 }]);
  });

  it('não exibe vencimento de fatura quando não há saldo a pagar', () => {
    render(createElement(CreditCardManager, {
      uid: 'uid-1', historyCoverage: 'complete', transactions: [], accounts: [account],
    }));
    expect(screen.queryByText(/vence \d/i)).not.toBeInTheDocument();
  });

  it.each(['2026-12-21', '2026-12-32', ''])(
    'pausa apenas o cartão com pagamento de data %j e fecha o formulário que ficou desatualizado',
    date => {
      withCards(
        { id: 'c1', ...cardInput('1000'), name: 'Cartão 1', limit: 100000 },
        { id: 'c2', ...cardInput('1000'), name: 'Cartão 2', limit: 100000 },
      );
      const props = { uid: 'uid-1', historyCoverage: 'complete' as const, accounts: [account] };
      const purchases = [
        { ...current, value_cents: 20000 as Centavos },
        { ...current, cardId: 'c2', value_cents: 8000 as Centavos },
      ];
      const { rerender } = render(createElement(CreditCardManager, { ...props, transactions: purchases }));
      fireEvent.click(screen.getByRole('button', { name: 'Pagar fatura' }));
      expect(screen.getByRole('dialog', { name: 'Pagar fatura' })).toBeInTheDocument();

      const payment = { ...current, id: 'pg', date, paidInvoiceMonth: '2026-12', value_cents: 2000 as Centavos };
      rerender(createElement(CreditCardManager, { ...props, transactions: [...purchases, payment] }));
      expect(screen.getByText(/pagamento agendado ou com data inválida/i)).toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Pagar fatura' })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Pagar fatura' })).not.toBeInTheDocument();
      expect(screen.queryByText(/820,00/)).not.toBeInTheDocument();
      expect(screen.queryByText(/Somando os/)).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: 'Cartão 2' }));
      expect(screen.getByRole('button', { name: 'Pagar fatura' })).toBeInTheDocument();
      expect(screen.getAllByText(/920,00/)).toHaveLength(1);
      fireEvent.click(screen.getByRole('button', { name: 'Cartão 1' }));

      rerender(createElement(CreditCardManager, { ...props, transactions: [...purchases, { ...payment, date: '2026-12-20' }] }));
      expect(screen.queryByText(/pagamento agendado ou com data inválida/i)).not.toBeInTheDocument();
      expect(screen.queryByRole('dialog', { name: 'Pagar fatura' })).not.toBeInTheDocument();
      expect(screen.getByRole('button', { name: 'Pagar fatura' })).toBeInTheDocument();
      expect(screen.getByText(/Somando os 2 cartões/)).toHaveTextContent('260,00');
      expect(screen.getAllByText(/820,00/)).toHaveLength(1);
      expect(mockRegisterTransaction).not.toHaveBeenCalled();
    },
  );

  it('não exibe limite livre nem margem segura com saldo de fatura antiga por conferir', () => {
    const charge = { ...previous, value_cents: 20003 } as Transaction;
    const payment = {
      ...previous, id: 'pagamento-parcial', date: '2026-12-17',
      value_cents: 3555, paidInvoiceMonth: '2026-11',
    } as Transaction;
    const { rerender } = render(createElement(CreditCardManager, {
      uid: 'uid-1', historyCoverage: 'complete', transactions: [current, charge, payment], accounts: [account],
    }));
    expect(screen.getByText('Saldo a conferir em faturas fechadas')).toBeInTheDocument();
    expect(screen.getByText(/164,48/)).toBeInTheDocument();
    expect(screen.getAllByText('Não confirmado')).toHaveLength(1);
    expect(screen.queryByText(/950,00/)).not.toBeInTheDocument();
    expect(screen.queryByText('Margem Segura')).not.toBeInTheDocument();
    expect(screen.queryByText(/\b(?:em atraso|inadimplente|quitada)\b/i)).not.toBeInTheDocument();

    rerender(createElement(CreditCardManager, {
      uid: 'uid-1', historyCoverage: 'complete', transactions: [current, charge, { ...payment, value_cents: 20003 as Centavos }],
      accounts: [account],
    }));
    expect(screen.queryByText('Saldo a conferir em faturas fechadas')).not.toBeInTheDocument();
    expect(screen.getAllByText('Limite livre estimado')).toHaveLength(1);
    expect(screen.getAllByText(/950,00/)).toHaveLength(1);
    expect(mockRegisterTransaction).not.toHaveBeenCalled();
  });

  it('exige selecionar a fatura no formulário e grava novembro mesmo após vencer', async () => {
    render(createElement(CreditCardManager, {
      uid: 'uid-1', historyCoverage: 'complete', transactions: [current, previous], accounts: [account],
    }));
    fireEvent.click(screen.getByRole('button', { name: 'Pagar fatura' }));
    fireEvent.change(screen.getByLabelText('Conta de origem'), { target: { value: 'a1' } });
    const submit = screen.getByRole('button', { name: 'Confirmar pagamento' });
    expect(submit).toBeDisabled();
    expect(mockRegisterTransaction).not.toHaveBeenCalled();

    const invoice = screen.getByLabelText('Qual fatura você pagou?');
    expect(screen.getByRole('option', { name: /Fechada.*05\/12\/2026.*15\/12\/2026/ })).toBeInTheDocument();
    fireEvent.change(invoice, { target: { value: '2026-11' } });
    expect(screen.getByRole('status')).toHaveTextContent(/200,00/);
    fireEvent.click(submit);
    await waitFor(() => expect(mockRegisterTransaction).toHaveBeenCalledOnce());
    expect(mockRegisterTransaction).toHaveBeenCalledWith('uid-1', expect.objectContaining({
      cardId: 'c1', accountId: 'a1', paidInvoiceMonth: '2026-11', value_cents: 20000, date: '2026-12-20',
    }));
  });

  it('recusa competência ausente e saldo desatualizado em vez de escolher a fatura aberta', async () => {
    const { result } = renderHook(() => useCreditCards('uid-1', [current, previous]));
    await expect(result.current.payInvoice('c1', 20000 as Centavos, 'a1', '2026-10')).rejects.toThrow('saldo da fatura mudou');
    await expect(result.current.payInvoice('c1', 10000 as Centavos, 'a1', '2026-11')).rejects.toThrow('saldo da fatura mudou');
    expect(mockRegisterTransaction).not.toHaveBeenCalled();
  });
});
