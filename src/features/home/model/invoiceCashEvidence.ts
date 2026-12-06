import type { CashEvent, Coverage, DateISO } from './homeKpis';

/** O chamador comprova o valor com o emissor; não use projeções de limite. */
export type InvoiceCashEvidence =
  | { source: 'issuer-reconciled'; cardId: string; period: string; dueDate: DateISO; observedOn: DateISO; openCents: number }
  | { source: 'settlement-unknown' };

type InvoiceObligations = {
  coverage: Coverage;
  events: readonly Extract<CashEvent, { kind: 'obligation' }>[];
};

function isCivilDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const ms = Date.parse(date + 'T00:00:00Z');
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === date;
}

/**
 * Subconjunto de faturas: o escopo precisa incluir todos os cartões e as
 * faturas vencidas ainda em aberto. Não certifica as outras fontes da projeção.
 * O valor já é líquido de pagamentos confirmados, inclusive os do próprio dia.
 * O período identifica o início da janela de faturamento, como paidInvoiceMonth.
 */
export function invoiceCashObligations(
  asOf: DateISO,
  scope: Coverage,
  invoices: readonly InvoiceCashEvidence[],
): InvoiceObligations {
  if (scope !== 'complete') return { coverage: scope, events: [] };
  if (!isCivilDate(asOf)) return { coverage: 'unavailable', events: [] };

  const events = new Map<string, Extract<CashEvent, { kind: 'obligation' }>>();
  for (const invoice of invoices) {
    if (invoice.source !== 'issuer-reconciled'
      || !invoice.cardId || invoice.cardId !== invoice.cardId.trim()
      || !/^\d{4}-(0[1-9]|1[0-2])$/.test(invoice.period)
      || !isCivilDate(invoice.dueDate) || !isCivilDate(invoice.observedOn)
      || invoice.observedOn > asOf || !Number.isSafeInteger(invoice.openCents)
      || invoice.openCents < 0) {
      return { coverage: 'partial', events: [] };
    }
    if (invoice.observedOn < asOf) return { coverage: 'stale', events: [] };

    const id = 'card-invoice:' + JSON.stringify([invoice.cardId, invoice.period]);
    const previous = events.get(id);
    if (previous && (previous.date !== invoice.dueDate || previous.cents !== invoice.openCents)) {
      return { coverage: 'partial', events: [] };
    }
    events.set(id, {
      id,
      date: invoice.dueDate,
      cents: invoice.openCents,
      kind: 'obligation',
      state: invoice.openCents === 0 ? 'settled' : 'open',
    });
  }
  return { coverage: 'complete', events: [...events.values()] };
}
