// src/lib/cardMerchants.ts
// Assinaturas e lojas do cartão (lote E). Ideias do Nubank (Minhas
// Assinaturas), Rocket Money e Monarch (cobranças recorrentes, aviso de
// aumento), Itaú Controle de Gastos (maiores gastos e pequenos gastos) e
// Monarch (gasto por loja). Funções puras sobre as faturas do cartão.
import type { CardStatementInvoice } from './cardStatement';
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isIncome } from '../utils/transactionUtils';

const shiftMonth = (ym: string, delta: number): string => {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};

/** Intermediários de pagamento que vêm antes do nome da loja ("PAYPAL *NETFLIX"). */
const PROCESSORS = /^(PAG|PAGSEGURO|PG|MP|MERCADOPAGO|EBN|EBANX|PAYPAL|PP|DM|EC|SUMUP|STONE|CIELO|GETNET|PICPAY)\s*\*\s*/;
const STOPWORDS = new Set(['DO', 'DA', 'DE', 'DOS', 'DAS', 'E']);
const CREDIT_WORDS = /^(ESTORNO|CASHBACK|REEMBOLSO|DEVOLUCAO)\s+(DE\s+)?/;

/**
 * Chave da loja: sem acento, sem número de parcela, sem intermediário de
 * pagamento, sem códigos com número e domínio, nas duas primeiras palavras.
 * "PAYPAL *NETFLIX.COM 12/01" e "Netflix.com" viram "NETFLIX".
 */
export function merchantKey(description: string): string {
  let s = description.normalize('NFD').replace(/\p{M}/gu, '').toUpperCase().trim();
  s = s.replace(CREDIT_WORDS, '');
  if (/^IFD\s*\*/.test(s)) return 'IFOOD';
  s = s.replace(PROCESSORS, '');
  s = s
    .replace(/\b\d{1,2}\s*\/\s*\d{1,2}\b/g, ' ')
    .replace(/\bPARC\w*\b/g, ' ')
    .replace(/\.COM(\.BR)?\b/g, ' ')
    .replace(/\b[A-Z]*\d[A-Z\d]*\b/g, ' ')
    .replace(/[^A-Z]+/g, ' ')
    .trim();
  // Duas palavras com sentido; "do", "da", "de" no meio vêm junto ("CAFE DO PONTO").
  const out: string[] = [];
  let significant = 0;
  for (const w of s.split(' ').filter(Boolean)) {
    if (significant === 2) break;
    if (STOPWORDS.has(w)) { if (out.length > 0) out.push(w); continue; }
    out.push(w);
    significant += 1;
  }
  while (out.length > 0 && STOPWORDS.has(out[out.length - 1]!)) out.pop();
  return out.join(' ') || description.trim().toUpperCase();
}

/** "NETFLIX" → "Netflix"; "IFOOD" → "iFood". */
export function merchantLabel(key: string): string {
  if (key === 'IFOOD') return 'iFood';
  return key
    .toLowerCase()
    .split(' ')
    .map((w, i) => (i > 0 && STOPWORDS.has(w.toUpperCase()) ? w : w.replace(/^\p{L}/u, c => c.toUpperCase())))
    .join(' ');
}

const isInstallment = (tx: Transaction) =>
  !!tx.installmentGroupId || (tx.installmentCount ?? 0) > 1 || /\b\d{1,2}\s*\/\s*\d{1,2}\b/.test(tx.description);

/**
 * Lançamento dividido entre categorias vira uma compra só: as partes têm o
 * mesmo splitGroupId e somam o valor da compra original.
 */
function mergeSplits(purchases: readonly Transaction[]): Transaction[] {
  const out: Transaction[] = [];
  const groups = new Map<string, Transaction>();
  for (const tx of purchases) {
    if (!tx.splitGroupId) { out.push(tx); continue; }
    const key = `${tx.splitGroupId}|${isIncome(tx.type) ? 'c' : 'd'}`;
    const seen = groups.get(key);
    if (!seen) {
      const merged = { ...tx, value_cents: getTransactionAbsCentavos(tx) } as Transaction;
      groups.set(key, merged);
      out.push(merged);
    } else {
      (seen as { value_cents: number }).value_cents += getTransactionAbsCentavos(tx);
    }
  }
  return out;
}

export interface CardSubscription {
  key: string;
  name: string;
  category: string;
  /** Valor da cobrança mais recente. */
  lastCents: number;
  /** Valor da cobrança anterior, quando mudou; null se igual ou sem anterior. */
  previousCents: number | null;
  /** Dia do mês da cobrança mais recente. */
  day: number;
  /** Quantos meses seguidos até a última cobrança. */
  months: number;
  /** Competência da última cobrança. */
  lastCompetencia: string;
  /** Ainda não apareceu na fatura atual (veio só na anterior). */
  pending: boolean;
}

export interface SubscriptionSummary {
  items: CardSubscription[];
  monthlyCents: number;
  yearlyCents: number;
}

/**
 * Cobranças que se repetem no cartão: a mesma loja, uma vez por fatura, em
 * pelo menos 2 faturas seguidas, sem parcelamento, perto do mesmo dia do mês
 * (até 4 dias de diferença) e com valor parecido (o maior até 1,5 vez o
 * menor). Entra só o que cobrou na fatura atual ou
 * na anterior: o que parou antes disso fica de fora.
 */
export function cardSubscriptions(
  invoices: readonly CardStatementInvoice[],
  currentCompetencia: string,
  lookbackMonths = 12,
): SubscriptionSummary {
  const oldest = shiftMonth(currentCompetencia, -(lookbackMonths - 1));
  // loja -> competência -> cobranças
  const byMerchant = new Map<string, Map<string, Transaction[]>>();
  for (const inv of invoices) {
    if (inv.competencia < oldest || inv.competencia > currentCompetencia) continue;
    for (const tx of mergeSplits(inv.purchases)) {
      if (isIncome(tx.type) || isInstallment(tx)) continue;
      const key = merchantKey(tx.description);
      const months = byMerchant.get(key) ?? new Map<string, Transaction[]>();
      months.set(inv.competencia, [...(months.get(inv.competencia) ?? []), tx]);
      byMerchant.set(key, months);
    }
  }

  const previous = shiftMonth(currentCompetencia, -1);
  const items: CardSubscription[] = [];
  for (const [key, months] of byMerchant) {
    const comps = [...months.keys()].sort();
    const last = comps[comps.length - 1]!;
    if (last !== currentCompetencia && last !== previous) continue;
    // Meses seguidos terminando na última cobrança, uma cobrança por mês.
    const run: Transaction[] = [];
    for (let comp = last; months.has(comp); comp = shiftMonth(comp, -1)) {
      const txs = months.get(comp)!;
      if (txs.length !== 1) break;
      run.unshift(txs[0]!);
    }
    if (run.length < 2) continue;
    const values = run.map(getTransactionAbsCentavos);
    const min = Math.min(...values);
    const max = Math.max(...values);
    if (min <= 0 || max > min * 1.5) continue;
    // Assinatura cobra perto do mesmo dia; compra que se repete por acaso, não.
    const days = run.map(tx => Number(String(tx.date).slice(8, 10)));
    if (Math.max(...days) - Math.min(...days) > 4) continue;
    const lastTx = run[run.length - 1]!;
    const lastCents = values[values.length - 1]!;
    const prevCents = values[values.length - 2]!;
    items.push({
      key,
      name: merchantLabel(key),
      category: lastTx.category ?? 'Diversos',
      lastCents,
      previousCents: prevCents !== lastCents ? prevCents : null,
      day: Number(String(lastTx.date).slice(8, 10)),
      months: run.length,
      lastCompetencia: last,
      pending: last !== currentCompetencia,
    });
  }
  items.sort((a, b) => b.lastCents - a.lastCents || a.name.localeCompare(b.name, 'pt-BR'));
  const monthlyCents = items.reduce((s, i) => s + i.lastCents, 0);
  return { items, monthlyCents, yearlyCents: monthlyCents * 12 };
}

export interface MerchantLine {
  key: string;
  name: string;
  totalCents: number;
  count: number;
  averageCents: number;
  sharePct: number;
}

export interface MerchantRanking {
  top: MerchantLine[];
  /** Compras menos estornos no período, como no total das faturas. */
  totalCents: number;
  merchantCount: number;
  /** Compras de até `smallLimitCents` no período. */
  small: { count: number; totalCents: number; sharePct: number; limitCents: number };
}

/**
 * Onde o dinheiro foi, por loja, nas faturas dadas. Estorno abate da própria
 * loja; o ticket médio conta só as compras. Pequenos gastos são compras de
 * até R$ 30,00 (como no Controle de Gastos do Itaú).
 */
export function topMerchants(
  invoices: readonly CardStatementInvoice[],
  limit = 5,
  smallLimitCents = 3000,
): MerchantRanking {
  const acc = new Map<string, { net: number; charges: number; count: number }>();
  let totalCharges = 0;
  let smallCount = 0;
  let smallTotal = 0;
  for (const inv of invoices) {
    for (const tx of mergeSplits(inv.purchases)) {
      const key = merchantKey(tx.description);
      const cents = getTransactionAbsCentavos(tx);
      const row = acc.get(key) ?? { net: 0, charges: 0, count: 0 };
      if (isIncome(tx.type)) {
        row.net -= cents;
      } else {
        row.net += cents;
        row.charges += cents;
        row.count += 1;
        totalCharges += cents;
        if (cents <= smallLimitCents) { smallCount += 1; smallTotal += cents; }
      }
      acc.set(key, row);
    }
  }
  const lines = [...acc.entries()]
    .filter(([, r]) => r.net > 0 && r.count > 0)
    .map(([key, r]) => ({ key, name: merchantLabel(key), totalCents: r.net, count: r.count, averageCents: Math.round(r.charges / r.count) }));
  // Total do período: compras menos todos os estornos, como nas faturas,
  // inclusive estorno de compra feita antes do período.
  const totalCents = [...acc.values()].reduce((s, r) => s + r.net, 0);
  // A parte de cada loja é sobre o que as lojas com gasto levaram.
  const spentCents = lines.reduce((s, l) => s + l.totalCents, 0);
  const pct = (v: number, base: number) => (base > 0 ? Math.round((v / base) * 100) : 0);
  const top = lines
    .sort((a, b) => b.totalCents - a.totalCents || a.name.localeCompare(b.name, 'pt-BR'))
    .slice(0, limit)
    .map(l => ({ ...l, sharePct: pct(l.totalCents, spentCents) }));
  return {
    top,
    totalCents,
    merchantCount: lines.length,
    small: { count: smallCount, totalCents: smallTotal, sharePct: pct(smallTotal, totalCharges), limitCents: smallLimitCents },
  };
}

/** Faturas dos últimos `months` meses até a atual (sem as futuras). */
export function invoicesInPeriod(
  invoices: readonly CardStatementInvoice[],
  currentCompetencia: string,
  months: number,
): CardStatementInvoice[] {
  const oldest = shiftMonth(currentCompetencia, -(months - 1));
  return invoices.filter(inv => inv.competencia >= oldest && inv.competencia <= currentCompetencia);
}
