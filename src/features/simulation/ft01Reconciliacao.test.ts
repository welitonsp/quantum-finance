// FT01 — Cartões (projectCardInvoices) e Gêmeo (useGemeloData) na mesma data:
// cada fatura entra uma vez, no mês do vencimento efetivo. Dados fictícios.
import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useGemeloData } from './useGemeloData';
import { futureInvoiceDueMonth, invoiceCompetenciaForDate, projectCardInvoices } from '../../lib/cardProjection';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

const TODAY = '2027-01-05'; // entre o fechamento (30/12) e o vencimento (10/01) da fatura de dezembro
const c = (n: number) => n as Centavos;
const card = { id: 'card-ft01', name: 'Cartão fictício', closingDay: 30, dueDay: 10, metrics: { limitCents: c(1_000_000) } };

function tx(id: string, over: Partial<Transaction>): Transaction {
  return { id, description: id, value_cents: c(0), type: 'saida', category: 'Outros', date: TODAY, cardId: card.id, ...over } as Transaction;
}

// Parcelas de 10.001 em jan, fev (fechamento limitado a 28) e mar; fatura de dez
// com pagamento parcial já feito; crédito/estorno no cartão.
const base: Transaction[] = [
  tx('compra-dez', { value_cents: c(20_000), date: '2026-12-15' }),
  tx('parcial-dez', { value_cents: c(5_000), date: '2027-01-03', paidInvoiceMonth: invoiceCompetenciaForDate('2026-12-15', 30) }),
  tx('parcela-1', { value_cents: c(10_001), date: '2027-01-05', installmentIndex: 1, installmentCount: 3 }),
  tx('parcela-2', { value_cents: c(10_001), date: '2027-02-05', installmentIndex: 2, installmentCount: 3 }),
  tx('parcela-3', { value_cents: c(10_001), date: '2027-03-05', installmentIndex: 3, installmentCount: 3 }),
];

const gemeo = (transactions: Transaction[]) => renderHook(() => useGemeloData({
  recurringTasks: [], debts: [], creditCards: [card] as never, transactions,
  historicalIncomeCents: c(0), historicalExpenseCents: c(0), confirmedCashBasis: true,
})).result.current;

const cartoes = (transactions: Transaction[]) => projectCardInvoices({
  cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, limitCents: card.metrics.limitCents,
  transactions, referenceDateISO: TODAY, paymentCutoff: 'reference-date',
});

beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date(`${TODAY}T15:00:00Z`)); });
afterEach(() => { vi.useRealTimers(); });

describe('FT01 — Cartões e Gêmeo na mesma data', () => {
  it('cada valor em aberto entra uma vez no Gêmeo, igual ao total da projeção de Cartões', () => {
    const proj = cartoes(base);
    const dna = gemeo(base);
    const total = dna.cardInvoicePayments.reduce((s, p) => s + p.paymentCents, 0);
    expect(total).toBe(proj.closedInvoiceCents + proj.currentInvoiceCents + proj.committedFutureCents);
    // 20.000 − 5.000 (parcial) + 3 × 10.001
    expect(total).toBe(15_000 + 30_003);
    expect(dna.hasUnverifiedPaymentDates).toBe(false);
  });

  it('meses do Gêmeo são os dos vencimentos efetivos, sem repetir fatura', () => {
    const proj = cartoes(base);
    const comps = [proj.closedCompetencia, proj.currentCompetencia, ...proj.futureInvoices.map(f => f.competencia)];
    expect(new Set(comps).size).toBe(comps.length);
    const dueMonths = comps.map(comp => futureInvoiceDueMonth(comp, card.closingDay, card.dueDay));
    expect(new Set(dueMonths).size).toBe(dueMonths.length);
    const months = gemeo(base).cardInvoicePayments.map(p => p.month);
    expect(new Set(months).size).toBe(months.length);
    expect([...months].sort((a, b) => a - b)).toEqual(months);
  });

  it('fevereiro: fechamento 30 vira 28/02 e a fatura vence em março, uma vez', () => {
    const febComp = invoiceCompetenciaForDate('2027-02-05', 30);
    expect(futureInvoiceDueMonth(febComp, 30, 10)).toBe('2027-03');
    expect(invoiceCompetenciaForDate('2027-02-28', 30)).not.toBe(febComp); // dia do fechamento já é a próxima
  });

  it('pagamento futuro ou sem data não abate e marca a fonte como pendente, sem zerar o restante', () => {
    const comp = cartoes(base).currentCompetencia;
    for (const date of ['2027-01-25', undefined]) {
      const withPending = [...base, tx('pag-pendente', { value_cents: c(3_000), date: date as string, paidInvoiceMonth: comp })];
      const dna = gemeo(withPending);
      expect(dna.hasUnverifiedPaymentDates).toBe(true);
      const total = dna.cardInvoicePayments.reduce((s, p) => s + p.paymentCents, 0);
      expect(total).toBe(45_003); // nada abatido, nada zerado
    }
  });

  it('pagamento parcial confirmado abate só a fatura indicada', () => {
    const proj = cartoes(base);
    expect(proj.closedInvoiceCents).toBe(15_000);
    expect(proj.currentInvoiceCents).toBe(10_001);
  });


  it('despesa fixa no cartão entra uma vez: a lançada na fatura (fixa), as próximas no vencimento', () => {
    const streaming = tx('streaming-jan', { description: 'Streaming', value_cents: c(3_990), date: '2027-01-02', isRecurring: true });
    const tarefa = {
      id: 'rec-streaming', description: 'Streaming', value: 39.9, value_cents: c(3_990), category: 'Lazer',
      type: 'saida' as const, frequency: 'mensal' as const, dueDay: 2, active: true, cardId: card.id,
      lastExecutedMonth: '2027-01',
    };
    const dna = renderHook(() => useGemeloData({
      recurringTasks: [tarefa], debts: [], creditCards: [card] as never, transactions: [...base, streaming],
      historicalIncomeCents: c(0), historicalExpenseCents: c(0), confirmedCashBasis: true,
    })).result.current;
    // Aparece nas despesas fixas, mas não sai da conta como fixa comum.
    expect(dna.fixedExpensesCents).toBe(3_990);
    expect(dna.fixedCashExpensesCents).toBe(0);
    // A compra de janeiro já está na fatura de janeiro (vence 10/02): valor devido.
    const total = dna.cardInvoicePayments.reduce((s, p) => s + p.paymentCents, 0);
    expect(total).toBe(15_000 + 30_003 + 3_990);
    // A de fevereiro (02/02) cai na fatura que vence 10/03, mês 2; uma por mês depois.
    expect(dna.cardRecurringPayments[0]).toEqual({ month: 2, paymentCents: 3_990 });
    expect(dna.cardRecurringPayments.every(p => p.paymentCents === 3_990)).toBe(true);
    expect(dna.cardRecurringPayments.map(p => p.month)).toEqual(
      Array.from({ length: dna.cardRecurringPayments.length }, (_, i) => i + 2));
  });

  it('despesa fixa num cartão sem datas conhecidas continua como fixa comum', () => {
    const tarefa = {
      id: 'rec-x', description: 'Academia', value: 100, value_cents: c(10_000), category: 'Saúde',
      type: 'saida' as const, frequency: 'mensal' as const, dueDay: 8, active: true, cardId: 'cartao-apagado',
    };
    const dna = renderHook(() => useGemeloData({
      recurringTasks: [tarefa], debts: [], creditCards: [card] as never, transactions: base,
      historicalIncomeCents: c(0), historicalExpenseCents: c(0), confirmedCashBasis: true,
    })).result.current;
    expect(dna.fixedCashExpensesCents).toBe(10_000);
    expect(dna.cardRecurringPayments).toEqual([]);
  });
});
