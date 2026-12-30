/**
 * cardInstallments.ts — Parcelas que ainda vão cair nas próximas faturas.
 * Motor puro, centavos inteiros, sem I/O. Nada daqui é gravado.
 *
 * A fatura importada traz cada parcela como "LOJA 04/10". Dela sai o que falta:
 * 05/10 na fatura seguinte, 06/10 na outra, até a 10/10. O cálculo anda junto
 * com as faturas: quando a próxima é importada, a parcela dela deixa de ser
 * prevista e passa a ser a lançada, sem contar duas vezes. Conferido com o
 * "Total para próximas faturas" impresso nas faturas do Itaú.
 *
 * Compra parcelada lançada à mão no app já tem todas as parcelas gravadas:
 * entra na lista, mas não é prevista de novo.
 *
 * Competência = mês de INÍCIO da janela da fatura (como em cardProjection).
 */
import type { Centavos } from '../shared/types/money';
import type { CardFutureInvoice, Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isExpense } from '../utils/transactionUtils';
import { invoiceCompetenciaForDate, invoiceDueDateISO, projectCardInvoices, type CardProjectionResult } from './cardProjection';

const TAIL = /[\s(-]*(?:parc(?:ela)?\.?\s*)?(\d{1,2})\s*\/\s*(\d{1,2})\s*\)?\s*$/i;

/** "AMAZON BR 04/10" → loja, parcela 4 de 10. null quando não é parcela. */
export function parseInstallment(description: string): { store: string; index: number; count: number } | null {
  const m = TAIL.exec(description);
  if (!m) return null;
  const index = Number(m[1]);
  const count = Number(m[2]);
  if (index < 1 || count < 2 || index > count) return null;
  const store = description.slice(0, m.index).trim();
  return store ? { store, index, count } : null;
}

export interface InstallmentDue { competencia: string; index: number; cents: Centavos }

export interface OpenInstallment {
  /** Id do lançamento mais recente da compra. */
  id: string;
  store: string;
  category: string;
  count: number;
  /** Última parcela que já entrou numa fatura até a aberta. */
  billedIndex: number;
  /** O que falta, da próxima para a última. */
  due: InstallmentDue[];
  remainingCents: Centavos;
  /** false: prevista a partir da fatura importada. true: já gravada no app. */
  recorded: boolean;
}

export interface InstallmentInput {
  cardId: string;
  closingDay: number;
  transactions: readonly Transaction[];
  todayISO: string;
}

const addMonths = (ym: string, delta: number): string => {
  const total = Number(ym.slice(0, 4)) * 12 + Number(ym.slice(5, 7)) - 1 + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
};
const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').replace(/\s+/g, ' ').toUpperCase().trim();
const sum = (due: readonly InstallmentDue[]) => due.reduce((s, d) => s + d.cents, 0) as Centavos;

interface Series {
  tx: Transaction; key: string; store: string; index: number; count: number; cents: number; competencia: string;
}

/** A primeira e a última parcela podem ter centavos de diferença. */
const sameValue = (a: number, b: number) => Math.abs(a - b) <= Math.max(100, Math.floor(b / 50));

/** Compras parceladas com parcelas por vir, da que mais falta pagar para a menor. */
export function openInstallments({ cardId, closingDay, transactions, todayISO }: InstallmentInput): OpenInstallment[] {
  const current = invoiceCompetenciaForDate(todayISO, closingDay);
  const groups = new Map<string, Transaction[]>();
  const invoices = new Map<string, { rows: Series[]; imported: boolean }>();

  for (const tx of transactions) {
    if (tx.cardId !== cardId || tx.isDeleted === true || tx.deletedAt || tx.paidInvoiceMonth !== undefined || !isExpense(tx.type)) continue;
    const date = String(tx.date || tx.createdAt || '').slice(0, 10);
    if (!date) continue;
    if (tx.installmentGroupId) {
      groups.set(tx.installmentGroupId, [...(groups.get(tx.installmentGroupId) ?? []), tx]);
      continue;
    }
    const competencia = invoiceCompetenciaForDate(date, closingDay);
    const invoice = invoices.get(competencia) ?? { rows: [], imported: false };
    invoices.set(competencia, invoice);
    invoice.imported ||= tx.source === 'pdf' || tx.source === 'csv' || tx.source === 'ofx';
    const parsed = parseInstallment(tx.description);
    if (parsed) invoice.rows.push({ ...parsed, tx, key: `${fold(parsed.store)}|${parsed.count}`, cents: getTransactionAbsCentavos(tx), competencia });
  }

  // Percorre as faturas em ordem: cada linha continua uma compra já vista ou começa outra.
  let open: Series[] = [];
  for (const [competencia, invoice] of [...invoices].sort(([a], [b]) => a.localeCompare(b))) {
    const seen = new Set<Series>();
    for (const row of invoice.rows.sort((a, b) => a.index - b.index)) {
      const same = open
        .filter(s => s.key === row.key && s.index === row.index - 1 && sameValue(s.cents, row.cents))
        // Duas compras iguais na mesma loja: cada linha continua a que ainda não andou nesta fatura.
        .sort((a, b) => Number(seen.has(a)) - Number(seen.has(b)) || Math.abs(a.cents - row.cents) - Math.abs(b.cents - row.cents))[0];
      if (same) { Object.assign(same, row); seen.add(same); }
      else { open.push(row); seen.add(row); }
    }
    // Fatura fechada e importada é completa: a parcela que não veio foi quitada antes ou cancelada.
    if (invoice.imported && competencia < current) open = open.filter(s => seen.has(s));
  }

  const out: OpenInstallment[] = [];
  for (const s of open) {
    const due: InstallmentDue[] = [];
    for (let index = s.index + 1; index <= s.count; index++) {
      const competencia = addMonths(s.competencia, index - s.index);
      if (competencia >= current) due.push({ competencia, index, cents: s.cents as Centavos });
    }
    if (due.length === 0) continue;
    out.push({
      id: s.tx.id, store: s.store, category: s.tx.category ?? 'Diversos', count: s.count,
      billedIndex: due[0]!.index - 1, due, remainingCents: sum(due), recorded: false,
    });
  }
  for (const txs of groups.values()) {
    const due = txs
      .map(tx => ({ tx, competencia: invoiceCompetenciaForDate(String(tx.date).slice(0, 10), closingDay) }))
      .filter(x => x.competencia > current)
      .sort((a, b) => a.competencia.localeCompare(b.competencia))
      .map(({ tx, competencia }): InstallmentDue => ({ competencia, index: tx.installmentIndex ?? 1, cents: getTransactionAbsCentavos(tx) }));
    const first = txs[0]!;
    if (due.length === 0) continue;
    out.push({
      id: first.id, store: parseInstallment(first.description)?.store ?? first.description, category: first.category ?? 'Diversos',
      count: first.installmentCount ?? txs.length, billedIndex: due[0]!.index - 1, due, remainingCents: sum(due), recorded: true,
    });
  }
  return out.sort((a, b) => b.remainingCents - a.remainingCents || a.store.localeCompare(b.store, 'pt-BR'));
}

/** Parcelas previstas (ainda não gravadas) somadas por fatura. */
export function plannedByInvoice(installments: readonly OpenInstallment[]): Map<string, Centavos> {
  const out = new Map<string, Centavos>();
  for (const item of installments) {
    if (item.recorded) continue;
    for (const d of item.due) out.set(d.competencia, ((out.get(d.competencia) ?? 0) + d.cents) as Centavos);
  }
  return out;
}

export interface CardCommitment {
  /** Parcelas previstas para a fatura aberta, ainda sem lançamento. */
  plannedCurrentCents: Centavos;
  futureInvoices: CardFutureInvoice[];
  committedFutureCents: Centavos;
  openTotalCents: Centavos;
  effectiveAvailableCents: Centavos;
}

/** Tudo o que já está comprometido no cartão: o lançado mais as parcelas previstas. */
export function cardCommitment(projection: CardProjectionResult, limitCents: Centavos, installments: readonly OpenInstallment[]): CardCommitment {
  const planned = plannedByInvoice(installments);
  const plannedCurrentCents = (planned.get(projection.currentCompetencia) ?? 0) as Centavos;
  planned.delete(projection.currentCompetencia);
  for (const inv of projection.futureInvoices) {
    planned.set(inv.competencia, ((planned.get(inv.competencia) ?? 0) + inv.netCents) as Centavos);
  }
  const futureInvoices = [...planned]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([competencia, netCents]) => ({ competencia, netCents }));
  const committedFutureCents = futureInvoices.reduce((s, f) => s + f.netCents, 0) as Centavos;
  const openTotalCents = (projection.closedInvoiceCents + projection.currentInvoiceCents + plannedCurrentCents + committedFutureCents) as Centavos;
  return {
    plannedCurrentCents, futureInvoices, committedFutureCents, openTotalCents,
    effectiveAvailableCents: Math.max(0, limitCents - openTotalCents) as Centavos,
  };
}

export interface UpcomingInvoice {
  competencia: string;
  /** Vencimento (YYYY-MM-DD); o mês dele é o mês em que o dinheiro sai da conta. */
  dueDateISO: string;
  status: 'fechada' | 'aberta' | 'futura';
  /** Já lançado na fatura, menos estornos e pagamentos ligados a ela. */
  launchedCents: Centavos;
  /** Parcelas já contratadas que ainda vão entrar nela. */
  plannedCents: Centavos;
  /** launchedCents + plannedCents. */
  totalCents: Centavos;
}

/**
 * Faturas a pagar de um cartão, da primeira a vencer para a última: a fechada
 * ainda não vencida, a aberta e as seguintes. A soma é o que se deve no cartão
 * (`openTotalCents`). Exige o histórico completo de lançamentos.
 */
export function upcomingInvoices(
  card: { id: string; closingDay: number; dueDay: number },
  transactions: Transaction[],
  todayISO: string,
): UpcomingInvoice[] {
  const { id: cardId, closingDay, dueDay } = card;
  const p = projectCardInvoices({ cardId, closingDay, dueDay, limitCents: 0 as Centavos, transactions, referenceDateISO: todayISO });
  const planned = plannedByInvoice(openInstallments({ cardId, closingDay, transactions, todayISO }));
  const launched = new Map<string, Centavos>([
    [p.closedCompetencia, p.closedInvoiceCents],
    [p.currentCompetencia, p.currentInvoiceCents],
    ...p.futureInvoices.map((f): [string, Centavos] => [f.competencia, f.netCents]),
  ]);
  return [...new Set([...launched.keys(), ...planned.keys()])].sort().map((competencia): UpcomingInvoice => {
    const launchedCents = (launched.get(competencia) ?? 0) as Centavos;
    const plannedCents = (planned.get(competencia) ?? 0) as Centavos;
    return {
      competencia,
      dueDateISO: invoiceDueDateISO(competencia, closingDay, dueDay),
      status: competencia === p.currentCompetencia ? 'aberta' : competencia > p.currentCompetencia ? 'futura' : 'fechada',
      launchedCents, plannedCents, totalCents: (launchedCents + plannedCents) as Centavos,
    };
  }).filter(i => i.totalCents > 0);
}
