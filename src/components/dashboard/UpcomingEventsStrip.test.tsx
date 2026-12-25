import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { UpcomingEventsStrip } from './UpcomingEventsStrip';
import { projectCardInvoices } from '../../lib/cardProjection';
import type { CreditCardWithMetrics, RecurringTask, Transaction } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';

const cents = (value: number): Centavos => value as Centavos;

function recurringTask(overrides: Partial<RecurringTask>): RecurringTask {
  return {
    id: 'task',
    description: 'Conta recorrente',
    value: 100,
    value_cents: cents(10_000),
    category: 'Casa',
    dueDay: 1,
    active: true,
    type: 'saida',
    frequency: 'mensal',
    ...overrides,
  };
}

function card(overrides: Partial<CreditCardWithMetrics>): CreditCardWithMetrics {
  return {
    id: 'card',
    name: 'Cartão Principal',
    limit: 1_000,
    closingDay: 1,
    dueDay: 2,
    color: '#fff',
    active: true,
    metrics: {
      limitVal: 1_000,
      faturaAtual: 100,
      faturaCents: cents(10_000),
      limitCents: cents(100_000),
      disponivelCents: cents(90_000),
      disponivel: 900,
      compromisso: 10,
      daysUntilDue: 5,
      isOverLimit: false,
      alertLevel: 'safe',
      committedFutureCents: cents(0),
      openTotalCents: cents(10_000),
      effectiveAvailableCents: cents(90_000),
      futureInvoices: [],
      invoicePaymentOptions: [],
    },
    ...overrides,
  };
}

function transaction(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-card',
    description: 'Compra cartão',
    value_cents: cents(10_000),
    schemaVersion: 2,
    type: 'saida',
    category: 'Cartão',
    date: '2026-07-15',
    cardId: 'card',
    ...overrides,
  } as Transaction;
}

describe('UpcomingEventsStrip', () => {
  it.each([
    { today: '2026-12-23', label: 'Amanhã', rule: 'antecipar', dueMonth: 12, dueDay: 25, frequency: 'anual' },
    { today: '2026-12-29', label: 'em 6 dias', rule: 'postergar', dueMonth: 1, dueDay: 1, frequency: 'mensal' },
  ] as const)('respeita o dia útil em $today com a regra $rule', ({ today, label, rule, dueMonth, dueDay, frequency }) => {
    render(
      <UpcomingEventsStrip
        recurringTasks={[recurringTask({ businessDayRule: rule, dueMonth, dueDay, frequency })]}
        creditCards={[]}
        transactions={[]}
        currentMonth={12}
        currentYear={2026}
        today={today}
      />,
    );
    expect(screen.getByText('Conta recorrente')).toBeInTheDocument();
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it.each([
    ['loading', 'Carregando recorrências para a agenda'],
    ['unavailable', 'Não foi possível confirmar as recorrências da agenda'],
  ] as const)('não publica recorrências quando a lista está %s', (recurringEventsStatus, notice) => {
    const props = {
      recurringTasks: [recurringTask({ description: 'Recorrência da lista parcial' })],
      creditCards: [card({})], transactions: [transaction({})],
      currentMonth: 7, currentYear: 2026, today: '2026-07-29',
    };
    const { rerender } = render(<UpcomingEventsStrip {...props} recurringEventsStatus={recurringEventsStatus} />);
    expect(screen.queryByText('Recorrência da lista parcial')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    expect(screen.getAllByText('Cartão Principal')).toHaveLength(2);
    rerender(<UpcomingEventsStrip {...props} recurringEventsStatus="ready" />);
    expect(screen.getByText('Recorrência da lista parcial')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('distingue lista de recorrências indisponível de lista confirmada vazia', () => {
    const props = {
      recurringTasks: [], creditCards: [], transactions: [],
      currentMonth: 7, currentYear: 2026, today: '2026-07-29',
    };
    const { rerender } = render(<UpcomingEventsStrip {...props} recurringEventsStatus="unavailable" />);
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível confirmar as recorrências da agenda');
    rerender(<UpcomingEventsStrip {...props} recurringEventsStatus="ready" />);
    expect(screen.queryByRole('region', { name: 'Próximos 7 dias' })).not.toBeInTheDocument();
  });

  it('mantém datas cadastradas e recorrências, sem valores de fatura com histórico incompleto', () => {
    const props = {
      recurringTasks: [recurringTask({ value_cents: cents(8000) })], creditCards: [card({})],
      transactions: [transaction({})], currentMonth: 7, currentYear: 2026, today: '2026-07-29',
    };
    const { rerender } = render(<UpcomingEventsStrip {...props} cardEventsStatus="dates-only" />);
    expect(screen.getByText('Dia de fechamento')).toBeInTheDocument();
    expect(screen.getByText('Dia de vencimento')).toBeInTheDocument();
    expect(screen.getByText('Conta recorrente')).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?80,00/)).toBeInTheDocument();
    expect(screen.queryByText(/R\$\s?100,00/)).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Valores das faturas não confirmados');

    rerender(<UpcomingEventsStrip {...props} cardEventsStatus="ready" />);
    expect(screen.getAllByText(/R\$\s?100,00/)).toHaveLength(2);
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    rerender(<UpcomingEventsStrip {...props} cardEventsStatus="unavailable" />);
    expect(screen.queryByText('Cartão Principal')).not.toBeInTheDocument();
    expect(screen.getByText('Conta recorrente')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível confirmar os cartões');
  });

  it.each(['2026-07-30', '2026-07-32', ''])(
    'mantém a data do vencimento sem confirmar pagamento com data %j',
    paymentDate => {
      const payment = transaction({ id: 'pg', paidInvoiceMonth: '2026-07', date: paymentDate });
      const other = card({ id: 'other', name: 'Outro cartão', closingDay: 20 });
      const props = {
        recurringTasks: [], creditCards: [card({}), other],
        currentMonth: 7, currentYear: 2026, today: '2026-07-29',
      };
      const purchases = [transaction({}), transaction({ cardId: 'other', value_cents: cents(8000) })];
      const { rerender } = render(<UpcomingEventsStrip {...props} transactions={[...purchases, payment]} />);
      expect(screen.getByText('Dia de vencimento')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent('Valores das faturas não confirmados');
      expect(screen.getByText(/R\$\s?80,00/)).toBeInTheDocument();

      // Pagamento válido e integral no dia de referência não deixa valor projetado.
      rerender(<UpcomingEventsStrip {...props} transactions={[...purchases, { ...payment, date: '2026-07-29' }]} />);
      expect(screen.queryByText('Dia de vencimento')).not.toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      expect(screen.getByText(/R\$\s?80,00/)).toBeInTheDocument();
    },
  );

  it.each([[2027, 28], [2028, 29]])(
    'exibe o mesmo valor de Cartões quando fechamento e vencimento caem no fim de fevereiro (%i)',
    (year, day) => {
      const today = `${year}-02-${day}`;
      const creditCard = card({ closingDay: 30, dueDay: 31 });
      const transactions = [
        transaction({ id: 'ciclo-anterior', date: `${year}-01-15`, value_cents: cents(7000) }),
        transaction({ id: 'ciclo-correto', date: `${year}-02-10`, value_cents: cents(24500) }),
        transaction({ id: 'parcial', date: `${year}-02-20`, paidInvoiceMonth: `${year}-01`, value_cents: cents(2500) }),
      ];
      const projection = projectCardInvoices({
        cardId: creditCard.id, closingDay: creditCard.closingDay, dueDay: creditCard.dueDay,
        referenceDateISO: today, limitCents: creditCard.metrics.limitCents, transactions,
      });
      expect(projection.closedDueDateISO).toBe(today);
      expect(projection.closedInvoiceCents).toBe(22000);
      render(<UpcomingEventsStrip
        recurringTasks={[]} creditCards={[creditCard]} transactions={transactions}
        currentMonth={2} currentYear={year} today={today}
      />);
      expect(screen.getByText('Vencimento')).toBeInTheDocument();
      expect(screen.getByText(/R\$\s?220,00/)).toBeInTheDocument();
      expect(screen.queryByText(/R\$\s?70,00/)).not.toBeInTheDocument();
    },
  );

  it.each([
    ['Crédito recebido', 20000, /R\$\s?200,00/],
    ['Estorno de pagamento', 20000, /R\$\s?200,00/],
    ['Estorno de compra', 15000, /R\$\s?150,00/],
  ] as const)('agenda e motor calculam a mesma fatura com %s', (description, expected, formatted) => {
    const today = '2027-02-28';
    const creditCard = card({ closingDay: 30, dueDay: 31 });
    const transactions = [
      transaction({ id: 'compra', date: '2027-02-10', value_cents: cents(20000) }),
      transaction({ id: 'credito', date: '2027-02-11', type: 'entrada', description, value_cents: cents(5000) }),
    ];
    const projection = projectCardInvoices({
      cardId: creditCard.id, closingDay: creditCard.closingDay, dueDay: creditCard.dueDay,
      referenceDateISO: today, limitCents: creditCard.metrics.limitCents, transactions,
    });
    render(<UpcomingEventsStrip
      recurringTasks={[]} creditCards={[creditCard]} transactions={transactions}
      currentMonth={2} currentYear={2027} today={today}
    />);
    expect(projection.closedInvoiceCents).toBe(expected);
    expect(screen.getByText(formatted)).toBeInTheDocument();
  });

  it('não mostra aviso de fatura se não há cartão ativo nem evento próximo', () => {
    render(<UpcomingEventsStrip
      recurringTasks={[]} creditCards={[]} transactions={[]} currentMonth={7} currentYear={2026}
      today="2026-07-29" cardEventsStatus="dates-only"
    />);
    expect(screen.queryByText('Próximos 7 dias')).not.toBeInTheDocument();
  });

  it('rolls monthly recurring and card events into the next month window', () => {
    render(
      <UpcomingEventsStrip
        recurringTasks={[recurringTask({ id: 'rent', description: 'Aluguel', dueDay: 2 })]}
        creditCards={[card({ closingDay: 1, dueDay: 2 })]}
        transactions={[transaction({})]}
        currentMonth={7}
        currentYear={2026}
        today="2026-07-29"
      />,
    );

    expect(screen.getByText('Aluguel')).toBeTruthy();
    expect(screen.getAllByText('Cartão Principal')).toHaveLength(2);
  });

  it('includes annual recurring tasks when their next occurrence is within 7 days', () => {
    render(
      <UpcomingEventsStrip
        recurringTasks={[
          recurringTask({
            id: 'iptu',
            description: 'IPTU',
            frequency: 'anual',
            dueMonth: 7,
            dueDay: 20,
          }),
        ]}
        creditCards={[]}
        transactions={[]}
        currentMonth={7}
        currentYear={2026}
        today="2026-07-19"
      />,
    );

    expect(screen.getByText('IPTU')).toBeTruthy();
    expect(screen.getByText('Amanhã')).toBeTruthy();
  });

  it('does not show legacy recurring incomes as upcoming commitments', () => {
    const { container } = render(
      <UpcomingEventsStrip
        recurringTasks={[
          recurringTask({
            id: 'salary',
            description: 'Salário',
            type: 'receita',
            dueDay: 20,
          }),
        ]}
        creditCards={[]}
        transactions={[]}
        currentMonth={7}
        currentYear={2026}
        today="2026-07-19"
      />,
    );

    expect(screen.queryByText('Salário')).toBeNull();
    expect(container.firstChild).toBeNull();
  });

  it('defaults annual recurring tasks without dueMonth to January', () => {
    const { container } = render(
      <UpcomingEventsStrip
        recurringTasks={[
          recurringTask({
            id: 'insurance',
            description: 'Seguro anual',
            frequency: 'anual',
            dueDay: 20,
          }),
        ]}
        creditCards={[]}
        transactions={[]}
        currentMonth={7}
        currentYear={2026}
        today="2026-07-19"
      />,
    );

    expect(screen.queryByText('Seguro anual')).toBeNull();
    expect(container.firstChild).toBeNull();
  });
});

it('leva à tela de origem sem atribuir R$ 0 à fatura ainda não confirmada', () => {
  const open = vi.fn();
  render(<UpcomingEventsStrip today="2026-07-29" recurringTasks={[recurringTask({})]}
    creditCards={[card({})]} transactions={[]} currentMonth={7} currentYear={2026}
    cardEventsStatus="dates-only" onOpenSource={open} />);
  fireEvent.click(screen.getByRole('button', { name: /Conta recorrente.*Contas a pagar/ }));
  fireEvent.click(screen.getByRole('button', { name: /Cartão Principal.*Vencimento.*Cartões/ }));
  expect(open.mock.calls).toEqual([['contas-a-pagar'], ['cards']]);
  expect(screen.getByRole('status')).toHaveTextContent('Valores das faturas não confirmados');
  expect(screen.queryByText(/R\$\s?0,00/)).not.toBeInTheDocument();
});

describe('UpcomingEventsStrip — salário previsto pela folha salva', () => {
  const payment = { source: 's', label: 'Fonte fictícia', reference: '2026-11', net: cents(400_000), date: '2026-12-28', estimated: false };
  const strip = (date: string) => render(<UpcomingEventsStrip recurringTasks={[]} creditCards={[]} transactions={[]}
    currentMonth={12} currentYear={2026} today="2026-12-23" payrollPayments={[{ ...payment, date }]} onOpenSource={open} />);
  const open = vi.fn();

  it('mostra a data como referência e abre Remuneração', () => {
    strip('2026-12-28');
    expect(screen.getByText('Salário previsto')).toBeInTheDocument();
    expect(screen.getByText(/Não entra no saldo nem em Posso gastar hoje/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Fonte fictícia · Salário previsto · conferir em Remuneração/ }));
    expect(open).toHaveBeenCalledWith('remuneracao');
  });

  it('fica fora quando o pagamento não cai nos próximos 7 dias', () => {
    strip('2027-01-05');
    expect(screen.queryByText('Fonte fictícia')).not.toBeInTheDocument();
  });
});
