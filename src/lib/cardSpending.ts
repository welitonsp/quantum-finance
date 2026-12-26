/**
 * cardSpending.ts — "Para onde foi" o dinheiro do cartão. Motor puro, centavos inteiros.
 *
 * Parte das faturas de `buildCardStatement`: a soma dos grupos é sempre
 * compras − estornos da fatura, e pagamento de fatura nunca entra.
 *
 * Os grupos são só de exibição, a categoria gravada não muda:
 *   - "Alimentação" se divide pelo nome da loja em Mercado e Lanches e
 *     restaurantes; o que o nome não diz fica em "Outros de alimentação";
 *   - Diversos, Outros e Importado viram "Sem categoria";
 *   - estorno abate o grupo da compra na mesma loja. Sem compra igual, fica em
 *     "Estornos" quando a categoria dele é genérica (Reembolso).
 */
import type { Centavos } from '../shared/types/money';
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isIncome } from '../utils/transactionUtils';
import type { CardStatementInvoice } from './cardStatement';
import { daysBetween } from './cardInsights';
import { merchantKey } from './cardMerchants';

export const MERCADO = 'Mercado';
export const LANCHES = 'Lanches e restaurantes';
export const OUTROS_ALIMENTACAO = 'Outros de alimentação';
export const SEM_CATEGORIA = 'Sem categoria';
export const ESTORNOS = 'Estornos';

const fold = (s: string | undefined) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim();

// Lojas virtuais têm "mercado" no nome e vendem de tudo: o nome não diz o que foi comprado.
const MARKETPLACE = /MERCADO ?LIVRE|MERCADO ?PAGO|AMAZON|SHOPEE|MAGALU|ALIEXPRESS/;
// Vem antes de mercado: "ESKIMO ATACADAO" é sorvete, "PADARIA E MERCEARIA" é lanche.
const LANCHE = /LANCH|PIZZ|BURG[UE]|SORVET|ESKIMO|\bACAI\b|PASTEL|PADARIA|PANIFIC|CONFEIT|CAFETERIA|\bCAFE\b|CHURRASC|RESTAUR|SUBWAY|SPOLETO|MC ?DONALD|IFOOD|^IFD|RAPPI|CHICKEN|MILKY? ?MOO|CACAU SHOW|SUSHI|JAPA|CHAPA|\bKIBE|SALGAD|ESFIHA|ESPET|FRANGO ?ASSAD|DOCERIA|CONVENIENCIA|\bBAR\b|\bBEER\b|HABIBS|GIRAFFAS|\bBOBS\b/;
const MERCADO_NOME = /MERCADO|\bSUP\b|MERCEARIA|ATACAD|ATACAREJO|ASSAI\b|CARREFOUR|SACOLAO|VERDUR|HORTI|\bCARNES?\b|CASADECARNE|ACOUGUE|FRIGORIF|LACTEO|LATICIN|DISTRIBUIDORA|EMPORIO/;

const GENERICAS = new Set(['', 'DIVERSOS', 'OUTROS', 'IMPORTADO', 'SEM CATEGORIA']);
const rawCategory = (tx: Transaction) => (typeof tx.category === 'string' ? tx.category.trim() : '');

/** Grupo de exibição de uma compra. */
export function spendGroup(tx: Pick<Transaction, 'category' | 'description'>): string {
  const category = typeof tx.category === 'string' ? tx.category.trim() : '';
  const key = fold(category);
  if (GENERICAS.has(key)) return SEM_CATEGORIA;
  if (key === 'MERCADO' || key === 'SUPERMERCADO') return MERCADO;
  if (key === 'RESTAURANTES' || key === 'LANCHES') return LANCHES;
  if (key !== 'ALIMENTACAO') return category;
  const name = fold(tx.description);
  if (MARKETPLACE.test(name)) return OUTROS_ALIMENTACAO;
  if (LANCHE.test(name)) return LANCHES;
  return MERCADO_NOME.test(name) ? MERCADO : OUTROS_ALIMENTACAO;
}

const compactKey = (tx: Transaction) => merchantKey(tx.description ?? '').replace(/ /g, '');
const MIN_PREFIX = 8;

/**
 * Função que dá o grupo de cada lançamento das faturas. O estorno segue a
 * compra mais recente da mesma loja; o cartão corta o nome em tamanhos
 * diferentes ("MEGAB" e "MEGABYTEM"), por isso vale também o começo igual.
 */
export function groupResolver(invoices: readonly CardStatementInvoice[]): (tx: Transaction) => string {
  const byStore = new Map<string, { group: string; date: string }>();
  for (const inv of invoices) {
    for (const tx of inv.purchases) {
      if (isIncome(tx.type)) continue;
      const key = compactKey(tx);
      const date = String(tx.date);
      const seen = byStore.get(key);
      if (!seen || date > seen.date) byStore.set(key, { group: spendGroup(tx), date });
    }
  }
  const credit = (tx: Transaction): string => {
    const key = compactKey(tx);
    const exact = byStore.get(key);
    if (exact) return exact.group;
    let best: { group: string; size: number; date: string } | null = null;
    for (const [store, { group, date }] of byStore) {
      const size = Math.min(store.length, key.length);
      if (size < MIN_PREFIX || !(store.startsWith(key) || key.startsWith(store))) continue;
      if (!best || size > best.size || (size === best.size && date > best.date)) best = { group, size, date };
    }
    if (best) return best.group;
    const category = fold(rawCategory(tx));
    return category === 'REEMBOLSO' || GENERICAS.has(category) ? ESTORNOS : spendGroup(tx);
  };
  return tx => (isIncome(tx.type) ? credit(tx) : spendGroup(tx));
}

export interface SpendLine {
  name: string;
  /** Compras menos estornos; negativo quando o estorno é maior. */
  cents: number;
  /** Parte do que foi gasto, 0–100 (inteiro). */
  sharePct: number;
  /** Quantas compras, sem contar estornos. */
  count: number;
  /** O mesmo grupo na base de comparação; null sem base. */
  previousCents: number | null;
  /** Compras e estornos do grupo, mais recentes primeiro. */
  purchases: Transaction[];
}

export interface CardSpending {
  /** Compras − estornos das faturas escolhidas. */
  totalCents: number;
  previousTotalCents: number | null;
  purchaseCount: number;
  lines: SpendLine[];
}

const signed = (tx: Transaction) => (isIncome(tx.type) ? -1 : 1) * getTransactionAbsCentavos(tx);

function sumByGroup(invoices: readonly CardStatementInvoice[], groupOf: (tx: Transaction) => string): Map<string, number> {
  const out = new Map<string, number>();
  for (const inv of invoices) {
    for (const tx of inv.purchases) out.set(groupOf(tx), (out.get(groupOf(tx)) ?? 0) + signed(tx));
  }
  return out;
}

export const hasPurchases = (inv: CardStatementInvoice): boolean => inv.purchases.some(tx => !isIncome(tx.type));

/** Faturas com compras que já começaram, da mais nova para a mais antiga: parcela futura ainda não é gasto. */
export const spentInvoices = (statement: readonly CardStatementInvoice[]): CardStatementInvoice[] =>
  statement.filter(i => i.status !== 'futura' && hasPurchases(i));

/** Gasto das faturas `period` por grupo, do maior para o menor, comparado com a fatura `previous`. */
export function cardSpending(
  period: readonly CardStatementInvoice[],
  groupOf: (tx: Transaction) => string,
  previous: CardStatementInvoice | null = null,
): CardSpending {
  const before = previous && hasPurchases(previous) ? sumByGroup([previous], groupOf) : null;
  const groups = new Map<string, { cents: number; count: number; purchases: Transaction[] }>();
  for (const inv of period) {
    for (const tx of inv.purchases) {
      const name = groupOf(tx);
      const g = groups.get(name) ?? { cents: 0, count: 0, purchases: [] };
      g.cents += signed(tx);
      if (!isIncome(tx.type)) g.count += 1;
      g.purchases.push(tx);
      groups.set(name, g);
    }
  }
  const positive = [...groups.values()].reduce((s, g) => s + Math.max(0, g.cents), 0);
  const lines = [...groups.entries()].map(([name, g]): SpendLine => ({
    name,
    cents: g.cents,
    sharePct: positive > 0 ? Math.round((Math.max(0, g.cents) * 100) / positive) : 0,
    count: g.count,
    previousCents: before ? before.get(name) ?? 0 : null,
    purchases: g.purchases.sort((a, b) => String(b.date).localeCompare(String(a.date))),
  })).sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name, 'pt-BR'));
  return {
    totalCents: lines.reduce((s, l) => s + l.cents, 0),
    previousTotalCents: before ? [...before.values()].reduce((s, v) => s + v, 0) : null,
    purchaseCount: lines.reduce((s, l) => s + l.count, 0),
    lines,
  };
}

export interface SpendMonth {
  invoice: CardStatementInvoice;
  cents: number;
}

/** Valor de cada fatura, da mais antiga para a mais nova; com `group`, só o daquele grupo. */
export function spendByInvoice(
  invoices: readonly CardStatementInvoice[],
  groupOf: (tx: Transaction) => string,
  group?: string,
): SpendMonth[] {
  return [...invoices]
    .sort((a, b) => a.competencia.localeCompare(b.competencia))
    .map(invoice => ({
      invoice,
      cents: invoice.purchases.reduce((s, tx) => (group === undefined || groupOf(tx) === group ? s + signed(tx) : s), 0),
    }));
}

export interface SpendChange { name: string; diffCents: number }

/** O que mais subiu e o que mais caiu contra a fatura anterior (diferença de R$ 20,00 ou mais). */
export function biggestChanges(lines: readonly SpendLine[], previousLines: readonly SpendLine[], minCents = 2000): {
  up: SpendChange | null; down: SpendChange | null;
} {
  const now = new Map(lines.map(l => [l.name, l.cents]));
  const before = new Map(previousLines.map(l => [l.name, l.cents]));
  const all = [...new Set([...now.keys(), ...before.keys()])]
    .filter(name => name !== ESTORNOS)
    .map(name => ({ name, diffCents: (now.get(name) ?? 0) - (before.get(name) ?? 0) }))
    .sort((a, b) => b.diffCents - a.diffCents);
  const top = all[0];
  const bottom = all[all.length - 1];
  return {
    up: top && top.diffCents >= minCents ? top : null,
    down: bottom && bottom.diffCents <= -minCents ? bottom : null,
  };
}

// ─── Ritmo, normal e compras a conferir ──────────────────────────────────────

/** Compras − estornos acumulados por dia da fatura (índice 0 = primeiro dia), até `untilISO`. */
export function invoicePace(invoice: CardStatementInvoice, untilISO?: string): Centavos[] {
  const length = daysBetween(invoice.startDateISO, invoice.closingDateISO);
  const days = untilISO ? Math.min(length, Math.max(1, daysBetween(invoice.startDateISO, untilISO) + 1)) : length;
  const perDay = Array.from({ length: days }, () => 0);
  for (const tx of invoice.purchases) {
    const day = Math.max(0, daysBetween(invoice.startDateISO, String(tx.date).slice(0, 10)));
    if (day < days) perDay[day]! += signed(tx);
  }
  let total = 0;
  return perDay.map(cents => (total += cents) as Centavos);
}

export const MIN_USUAL = 3;

/**
 * Média por grupo das faturas anteriores: é o "normal" da pessoa. Fatura sem o
 * grupo conta como zero. null com menos de 3 faturas.
 */
export function usualByGroup(
  before: readonly CardStatementInvoice[],
  groupOf: (tx: Transaction) => string,
): Map<string, number> | null {
  if (before.length < MIN_USUAL) return null;
  return new Map([...sumByGroup(before, groupOf)].map(([name, cents]) => [name, Math.round(cents / before.length)]));
}

/** Grupos bem acima da média: 25% e R$ 50,00 ou mais. Os maiores excessos primeiro. */
export function aboveUsual(lines: readonly SpendLine[], usual: ReadonlyMap<string, number>): { name: string; cents: number; usualCents: number }[] {
  return lines
    .map(l => ({ name: l.name, cents: l.cents, usualCents: Math.max(0, usual.get(l.name) ?? 0) }))
    .filter(l => l.usualCents > 0 && l.cents - l.usualCents >= 5000 && l.cents * 4 >= l.usualCents * 5)
    .sort((a, b) => (b.cents - b.usualCents) - (a.cents - a.usualCents));
}

export const isInstallmentPurchase = (tx: Transaction): boolean =>
  !!tx.installmentGroupId || (tx.installmentCount ?? 0) > 1 || /\b\d{1,2}\s*\/\s*\d{1,2}\b/.test(tx.description);

export interface PurchaseToCheck {
  tx: Transaction;
  /** `repetida`: mesma loja, valor e dia. `alta`: o dobro ou mais da média da loja. */
  reason: 'repetida' | 'alta';
  /** Quantas vezes apareceu (repetida). */
  times: number;
  /** Média das compras anteriores na loja (alta). */
  averageCents: number;
}

/**
 * Compras da fatura que valem uma olhada: cobrança igual no mesmo dia (a partir
 * de R$ 10,00) e compra muito acima da média da loja (3 compras anteriores ou
 * mais e pelo menos R$ 50,00 acima). Parcelas e partes de uma compra dividida
 * ficam de fora, e a repetida que já foi estornada também.
 */
export function purchasesToCheck(invoice: CardStatementInvoice, all: readonly CardStatementInvoice[]): PurchaseToCheck[] {
  const plain = (tx: Transaction) => !isIncome(tx.type) && !tx.splitGroupId && !isInstallmentPurchase(tx);
  const out: PurchaseToCheck[] = [];

  const same = new Map<string, Transaction[]>();
  for (const tx of invoice.purchases.filter(plain)) {
    const cents = getTransactionAbsCentavos(tx);
    if (cents < 1000) continue;
    const key = `${compactKey(tx)}|${cents}|${String(tx.date).slice(0, 10)}`;
    same.set(key, [...(same.get(key) ?? []), tx]);
  }
  const refunded = (tx: Transaction) => all.some(inv => inv.purchases.some(credit =>
    isIncome(credit.type) && compactKey(credit) === compactKey(tx)
    && getTransactionAbsCentavos(credit) === getTransactionAbsCentavos(tx) && String(credit.date) >= String(tx.date)));
  for (const txs of same.values()) {
    if (txs.length > 1 && !refunded(txs[0]!)) out.push({ tx: txs[0]!, reason: 'repetida', times: txs.length, averageCents: 0 });
  }

  const history = new Map<string, number[]>();
  for (const inv of all) {
    if (inv.competencia >= invoice.competencia) continue;
    for (const tx of inv.purchases.filter(plain)) {
      const key = compactKey(tx);
      history.set(key, [...(history.get(key) ?? []), getTransactionAbsCentavos(tx)]);
    }
  }
  const high: PurchaseToCheck[] = [];
  for (const tx of invoice.purchases.filter(plain)) {
    const past = history.get(compactKey(tx)) ?? [];
    if (past.length < MIN_USUAL) continue;
    const averageCents = Math.round(past.reduce((s, v) => s + v, 0) / past.length);
    const cents = getTransactionAbsCentavos(tx);
    if (cents >= averageCents * 2 && cents - averageCents >= 5000) high.push({ tx, reason: 'alta', times: 1, averageCents });
  }
  high.sort((a, b) => (getTransactionAbsCentavos(b.tx) - b.averageCents) - (getTransactionAbsCentavos(a.tx) - a.averageCents));
  return [...out, ...high];
}
