import type { CashEvent, CashForecastInput, Coverage, DateISO } from './homeKpis';

/** O chamador comprova o valor com o emissor; não use projeções de limite. */
export type InvoiceCashEvidence =
  | { source: 'issuer-reconciled'; cardId: string; period: string; dueDate: DateISO; observedOn: DateISO; openCents: number }
  | { source: 'settlement-unknown' };

export type InvoiceObligations = {
  coverage: Coverage;
  events: readonly Extract<CashEvent, { kind: 'obligation' }>[];
};

const invoiceId = (cardId: string, period: string) => 'card-invoice:' + JSON.stringify([cardId, period]);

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
  let hasStaleEvidence = false;
  for (const invoice of invoices) {
    if (invoice.source !== 'issuer-reconciled'
      || !invoice.cardId || invoice.cardId !== invoice.cardId.trim()
      || !/^\d{4}-(0[1-9]|1[0-2])$/.test(invoice.period)
      || !isCivilDate(invoice.dueDate) || !isCivilDate(invoice.observedOn)
      || invoice.observedOn > asOf || !Number.isSafeInteger(invoice.openCents)
      || invoice.openCents < 0) {
      return { coverage: 'partial', events: [] };
    }
    // Continue validating the complete set so malformed or conflicting rows
    // always take precedence over staleness, regardless of input ordering.
    if (invoice.observedOn < asOf) hasStaleEvidence = true;

    const id = invoiceId(invoice.cardId, invoice.period);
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
  if (hasStaleEvidence) return { coverage: 'stale', events: [] };
  return { coverage: 'complete', events: [...events.values()] };
}


/** Um espelho em Contas a Pagar precisa de vínculo explícito, não aproximação por valor ou data. */
export type RegisteredForecastEntry =
  | { role: 'independent'; event: CashEvent }
  | { role: 'invoice-mirror'; cardId: string; period: string }
  | { role: 'unclassified' };

/** Combina faturas com os demais vencimentos, sem certificar fontes incompletas. */
export function combineForecastObligations(
  invoices: InvoiceObligations,
  other: { coverage: Coverage; entries: readonly RegisteredForecastEntry[] },
  unmodeledFutureCentsPerDay: number | null,
): CashForecastInput {
  const incomplete = (coverage: Exclude<Coverage, 'complete'>): CashForecastInput =>
    ({ coverage, events: [], unmodeledFutureCentsPerDay: null });

  if (invoices.coverage !== 'complete') return incomplete(invoices.coverage);
  if (other.coverage !== 'complete') return incomplete(other.coverage);

  const matchedInvoiceIds = new Set(invoices.events.map(event => event.id));
  const independent = new Map<string, CashEvent>();
  for (const entry of other.entries) {
    if (entry.role === 'unclassified') return incomplete('partial');
    if (entry.role === 'invoice-mirror') {
      if (!matchedInvoiceIds.has(invoiceId(entry.cardId, entry.period))) return incomplete('partial');
      continue; // Só o valor verificado da fatura entra no caixa.
    }
    const event = entry.event;
    if (!event.id || event.id !== event.id.trim() || event.id.startsWith('card-invoice:')
      || !isCivilDate(event.date) || !Number.isSafeInteger(event.cents) || event.cents < 0) {
      return incomplete('partial');
    }
    const previous = independent.get(event.id);
    if (previous && (previous.date !== event.date || previous.cents !== event.cents
      || previous.kind !== event.kind || previous.state !== event.state)) return incomplete('partial');
    independent.set(event.id, event);
  }

  if (unmodeledFutureCentsPerDay !== null
    && (!Number.isSafeInteger(unmodeledFutureCentsPerDay) || unmodeledFutureCentsPerDay < 0)) {
    return incomplete('partial');
  }
  return { coverage: 'complete', events: [...invoices.events, ...independent.values()], unmodeledFutureCentsPerDay };
}
