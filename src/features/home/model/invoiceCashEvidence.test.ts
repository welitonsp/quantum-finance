import { describe, expect, it } from 'vitest';
import { projectCardInvoices } from '../../../lib/cardProjection';
import type { Centavos } from '../../../shared/types/money';
import type { Transaction } from '../../../shared/types/transaction';
import { calculateCash } from './homeKpis';
import { combineForecastObligations, invoiceCashObligations, type InvoiceCashEvidence, type RegisteredForecastEntry } from './invoiceCashEvidence';

const cents = (n: number) => n as Centavos;
const today = '2026-12-06';
const cardId = 'cartao-ficticio';
const invoice = {
  source: 'issuer-reconciled', cardId, period: '2026-10',
  dueDate: '2026-12-05', observedOn: today, openCents: 50000,
} as const satisfies InvoiceCashEvidence;

function predict(rows: readonly InvoiceCashEvidence[]) {
  const forecast = invoiceCashObligations(today, 'complete', rows);
  return calculateCash(today, { coverage: 'complete', clearedCents: 40000, encumberedCents: 0 }, {
    ...forecast, unmodeledFutureCentsPerDay: null,
  });
}

describe('faturas no caixa da Home', () => {
  it('preserva limite do cartão, mas trata R$ 500 vencidos uma única vez no caixa', () => {
    const charge = {
      id: 'compra', cardId, date: '2026-10-21', value_cents: cents(60000),
      type: 'saida', category: 'Teste', source: 'manual',
    } as Transaction;
    const payment = {
      ...charge, id: 'pagamento', date: '2026-12-04', value_cents: cents(10000), paidInvoiceMonth: '2026-10',
    };
    const projection = (date: string) => projectCardInvoices({
      cardId, closingDay: 20, dueDay: 5, limitCents: cents(200000),
      referenceDateISO: date, transactions: [charge, payment],
    });
    expect(projection('2026-12-05').closedInvoiceCents).toBe(50000);
    expect(projection(today).closedInvoiceCents).toBe(0);
    expect(invoiceCashObligations(today, 'complete', [invoice, invoice]).events).toHaveLength(1);
    expect(predict([invoice, invoice])).toEqual({
      available: { state: 'ready', value: 40000 },
      closing: { state: 'ready', value: { mode: 'known-bills-only', closingCents: -10000, firstNegativeDate: today } },
    });
  });

  it('preserva caixa de hoje e omite projeção sem confirmação da fatura', () => {
    expect(predict([{ source: 'settlement-unknown' }])).toEqual({
      available: { state: 'ready', value: 40000 }, closing: { state: 'partial' },
    });
    expect(invoiceCashObligations(today, 'partial', [])).toEqual({ coverage: 'partial', events: [] });
  });

  it('não considera uma fatura paga se a evidência for antiga ou conflitante', () => {
    expect(predict([{ ...invoice, openCents: 0, observedOn: '2026-12-05' }]).closing).toEqual({ state: 'stale' });
    expect(predict([invoice, { ...invoice, openCents: 0 }]).closing).toEqual({ state: 'partial' });
    expect(predict([{ ...invoice, openCents: -1 }]).closing).toEqual({ state: 'partial' });
    expect(predict([{ ...invoice, dueDate: '2026-02-30' }]).closing).toEqual({ state: 'partial' });
  });

  it('classifica conflito acima de desatualização, independentemente da ordem', () => {
    const stale = { ...invoice, observedOn: '2026-12-05' };
    const conflicting = { ...invoice, openCents: 0 };
    for (const rows of [[stale, conflicting], [conflicting, stale]]) {
      expect(invoiceCashObligations(today, 'complete', rows)).toEqual({ coverage: 'partial', events: [] });
    }
  });

  it('não debita novamente uma fatura confirmadamente quitada', () => {
    expect(predict([{ ...invoice, openCents: 0 }]).closing).toEqual({
      state: 'ready', value: { mode: 'known-bills-only', closingCents: 40000, firstNegativeDate: null },
    });
  });

  it('não antecipa uma obrigação com vencimento no mês seguinte', () => {
    expect(predict([{ ...invoice, dueDate: '2027-01-05', period: '2026-11' }]).closing).toEqual({
      state: 'ready', value: { mode: 'known-bills-only', closingCents: 40000, firstNegativeDate: null },
    });
  });
});


describe('conciliação com os vencimentos registrados', () => {
  const mirror = { role: 'invoice-mirror', cardId, period: invoice.period } as const;
  const rent = {
    role: 'independent',
    event: { id: 'aluguel', date: invoice.dueDate, cents: 50000, kind: 'obligation', state: 'open' },
  } as const;
  const evidence = (openCents = 50000) => invoiceCashObligations(today, 'complete', [{ ...invoice, openCents }]);
  const forecast = (entries: RegisteredForecastEntry[], openCents?: number) =>
    combineForecastObligations(evidence(openCents), { coverage: 'complete', entries }, null);
  const cash = { coverage: 'complete', clearedCents: 40000, encumberedCents: 0 } as const;

  it('retém a fatura uma vez, sem omitir outra conta com a mesma data e valor', () => {
    const f = forecast([mirror, mirror, rent, rent]);
    expect(f.events).toHaveLength(2);
    expect(calculateCash(today, cash, f).closing).toEqual({
      state: 'ready', value: { mode: 'known-bills-only', closingCents: -60000, firstNegativeDate: today },
    });
  });

  it('não volta a cobrar uma fatura quitada que aparece como espelho', () => {
    expect(calculateCash(today, cash, forecast([mirror], 0)).closing).toEqual({
      state: 'ready', value: { mode: 'known-bills-only', closingCents: 40000, firstNegativeDate: null },
    });
  });

  it('suprime projeção quando há espelho sem evidência correspondente ou conta sem classificação', () => {
    for (const entry of [{ ...mirror, period: '2026-09' }, { role: 'unclassified' }] as const) {
      expect(calculateCash(today, cash, forecast([entry]))).toEqual({
        available: { state: 'ready', value: 40000 }, closing: { state: 'partial' },
      });
    }
  });

  it('não aceita listas parciais nem obrigações independentes conflitantes', () => {
    expect(combineForecastObligations(evidence(), { coverage: 'unavailable', entries: [] }, null).coverage)
      .toBe('unavailable');
    const conflict = { ...rent, event: { ...rent.event, cents: 1 } };
    expect(forecast([rent, conflict]).coverage).toBe('partial');
  });
});
