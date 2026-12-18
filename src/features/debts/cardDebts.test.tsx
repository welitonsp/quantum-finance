import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import CardDebtsSection from './CardDebtsSection';
import type { Centavos } from '../../shared/types/money';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { cardsWithConfirmedPayments, buildCardDebts, competenciaLabel, dayMonthLabel, sumCardDebts } from './cardDebts';

function card(id: string, over: Partial<CreditCardWithMetrics['metrics']> & { active?: boolean; name?: string } = {}): CreditCardWithMetrics {
  const { active = true, name = id, ...metrics } = over;
  return {
    id, name, limit: 5000, closingDay: 5, dueDay: 12, color: '#000', active,
    metrics: {
      limitVal: 5000, faturaAtual: 0, faturaCents: 0 as Centavos, limitCents: 500000 as Centavos,
      disponivelCents: 500000 as Centavos, disponivel: 5000, compromisso: 0, daysUntilDue: 10,
      isOverLimit: false, alertLevel: 'safe', committedFutureCents: 0 as Centavos,
      closedInvoiceCents: 0 as Centavos, closedDueDateISO: null, openTotalCents: 0 as Centavos,
      effectiveAvailableCents: 500000 as Centavos, futureInvoices: [], invoicePaymentOptions: [],
      ...metrics,
    },
  };
}

describe('buildCardDebts', () => {
  it('soma fatura fechada, atual e parcelas futuras de cada cartão', () => {
    const list = buildCardDebts([card('nubank', {
      closedInvoiceCents: 30000 as Centavos, closedDueDateISO: '2026-12-25',
      faturaCents: 12000 as Centavos,
      futureInvoices: [
        { competencia: '2027-02', netCents: 5000 as Centavos },
        { competencia: '2027-01', netCents: 5000 as Centavos },
        { competencia: '2027-03', netCents: 0 as Centavos },
      ],
    })]);
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({
      cardId: 'nubank', closedCents: 30000, closedDueDateISO: '2026-12-25', currentCents: 12000,
      futureCents: 10000, futureMonths: 2, lastDueMonth: '2027-03', totalCents: 52000,
    });
  });

  it('deixa de fora cartão inativo ou sem saldo, e ordena do maior para o menor', () => {
    const list = buildCardDebts([
      card('a', { faturaCents: 1000 as Centavos }),
      card('b', { faturaCents: 9000 as Centavos }),
      card('c', { faturaCents: 5000 as Centavos, active: false }),
      card('d'),
    ]);
    expect(list.map(d => d.cardId)).toEqual(['b', 'a']);
    expect(sumCardDebts(list)).toBe(10000);
  });

  it('ignora valores que não são centavos inteiros positivos', () => {
    const list = buildCardDebts([card('x', {
      faturaCents: -500 as Centavos,
      closedInvoiceCents: 10.5 as unknown as Centavos,
      closedDueDateISO: '2026-12-25',
      futureInvoices: [{ competencia: '2027-01', netCents: 700 as Centavos }],
    })]);
    expect(list[0]).toMatchObject({ closedCents: 0, closedDueDateISO: null, currentCents: 0, totalCents: 700 });
  });
});

describe('rótulos', () => {
  it('formata competência e dia/mês', () => {
    expect(competenciaLabel('2027-03')).toBe('mar/27');
    expect(competenciaLabel('xx')).toBe('xx');
    expect(dayMonthLabel('2026-12-25')).toBe('25/12');
  });
});

describe('CardDebtsSection', () => {
  it('mostra cada cartão com total e detalhes', () => {
    const list = buildCardDebts([card('nubank', {
      name: 'Nubank', faturaCents: 12000 as Centavos,
      futureInvoices: [{ competencia: '2027-01', netCents: 5000 as Centavos }],
    })]);
    render(<CardDebtsSection status="ready" cardDebts={list} />);
    expect(screen.getByRole('heading', { name: /Cartões a vencer/ })).toBeInTheDocument();
    expect(screen.getByText('Nubank')).toBeInTheDocument();
    expect(screen.getByText(/Parcelas futuras \(1 fatura, até fev\/27\)/)).toBeInTheDocument();
  });

  it('avisa enquanto o histórico não está completo e some sem cartões', () => {
    const { rerender, container } = render(<CardDebtsSection status="loading" cardDebts={[]} />);
    expect(screen.getByRole('status')).toHaveTextContent('Carregando lançamentos');
    rerender(<CardDebtsSection status="ready" cardDebts={[]} />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe('pagamento de fatura agendado', () => {
  const C = 'card-agendado';
  const t = (id: string, over: Record<string, unknown>) =>
    ({ id, description: id, value_cents: 0, type: 'saida', category: 'Outros', cardId: C, ...over }) as unknown as Transaction;
  const transactions = [
    t('compra', { value_cents: 20_000, date: '2026-12-15' }),
    t('agendado', { value_cents: 8_000, date: '2027-01-08', paidInvoiceMonth: '2026-11', accountId: 'acc' }),
  ];
  // Métricas como a tela de Cartões calcula hoje: já abatem o pagamento agendado.
  const base = { ...card(C, { closedInvoiceCents: 12_000 as Centavos }), closingDay: 30, dueDay: 10 };

  it('não abate da dívida antes da data do pagamento', () => {
    const [fixed] = cardsWithConfirmedPayments([base], transactions, '2027-01-07');
    expect(buildCardDebts(fixed ? [fixed] : [])[0]?.closedCents).toBe(20_000);
  });
  it('no dia do pagamento, abate', () => {
    const [fixed] = cardsWithConfirmedPayments([base], transactions, '2027-01-08');
    expect(buildCardDebts(fixed ? [fixed] : [])[0]?.closedCents).toBe(12_000);
  });
  it('cartão sem pagamento agendado fica como está', () => {
    const other = card('outro', { faturaCents: 5_000 as Centavos });
    expect(cardsWithConfirmedPayments([other], transactions, '2027-01-07')[0]).toBe(other);
  });
});
