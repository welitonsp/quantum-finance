/**
 * Rentabilidade de um investimento por período. Motor puro: sem React e sem I/O.
 *
 * Entrada: o saldo inicial da conta, os saldos que a pessoa informou (um por mês)
 * e o que entrou e saiu da conta. Entre dois saldos seguidos:
 *
 *   ganho = saldo final − saldo inicial − (aplicado − resgatado)
 *   rentabilidade = ganho ÷ dinheiro que ficou investido, em média, no trecho
 *
 * O dinheiro médio pesa cada aporte pelos dias em que rendeu (método de Dietz
 * modificado). Os trechos são encadeados por multiplicação, então aplicar mais
 * não aparece como rendimento. Centavos inteiros; Decimal só nas divisões.
 */
import Decimal from 'decimal.js';
import { accountMove } from '../../lib/accountStatement';
import type { Centavos } from '../../shared/types/money';
import type { Account, Transaction } from '../../shared/types/transaction';
import { getTransactionAbsCentavos, isInvestmentMovement } from '../../utils/transactionUtils';

/** Saldo do investimento no fim de um dia. */
export interface ValuePoint { date: string; cents: Centavos }
/** Aporte (positivo) ou resgate (negativo). */
export interface Flow { date: string; cents: Centavos }
export interface InformedValue extends ValuePoint { accountId: string }

export interface Stretch {
  from: string;
  to: string;
  startCents: Centavos;
  endCents: Centavos;
  netFlowCents: Centavos;
  gainCents: Centavos;
  /** 0.0123 = 1,23%. null quando não havia dinheiro investido para comparar. */
  rate: number | null;
}
export interface PeriodReturn extends Stretch { stretches: Stretch[] }
export interface Series { points: ValuePoint[]; flows: Flow[] }

export type Period = 'mes' | 'ano' | '12m' | 'tudo';

const DAY_MS = 86_400_000;
const daysBetween = (from: string, to: string) => (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS;
const byDate = (a: { date: string }, b: { date: string }) => a.date.localeCompare(b.date);
const plain = (text: string | undefined) => (text ?? '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const COST = /\b(?:ir|irrf|iof|impostos?|taxas?|tarifas?|custodia|corretagem|come[ -]?cotas)\b/;
const YIELD = /\b(?:rend|rendimentos?|dividendos?|juros|jcp|proventos?|cupom)\b/;

/**
 * Lançamento da própria conta de investimento que faz parte do resultado:
 * rendimento creditado, imposto ou taxa. O resto é dinheiro que entrou ou saiu.
 */
function isResult(tx: Transaction): boolean {
  if (tx.type === 'transferencia') return false;
  const text = plain(tx.description);
  if (tx.type === 'saida') return COST.test(text);
  if (YIELD.test(text)) return true;
  return plain(tx.category).trim() === 'investimento' && !isInvestmentMovement(tx);
}

export function buildSeries(account: Account, informed: readonly InformedValue[], transactions: readonly Transaction[]): Series {
  const opening = account.openingDate;
  if (!opening || account.openingBalance === undefined) return { points: [], flows: [] };
  const points = informed
    .filter(v => v.accountId === account.id && v.date > opening)
    .map(({ date, cents }) => ({ date, cents }))
    .sort(byDate);
  const flows: Flow[] = [];
  for (const tx of transactions) {
    const date = String(tx.date ?? '').slice(0, 10);
    if (date <= opening) continue;
    const move = accountMove(tx, account.id);
    if (move && !isResult(tx)) flows.push({ date, cents: move.deltaCents as Centavos });
  }
  return { points: [{ date: opening, cents: account.openingBalance }, ...points], flows: flows.sort(byDate) };
}

export function measureStretch(start: ValuePoint, end: ValuePoint, flows: readonly Flow[]): Stretch {
  const days = daysBetween(start.date, end.date);
  let net = 0;
  let invested = new Decimal(start.cents);
  for (const flow of flows) {
    if (flow.date <= start.date || flow.date > end.date) continue;
    net += flow.cents;
    invested = invested.plus(new Decimal(flow.cents).times(daysBetween(flow.date, end.date)).div(days));
  }
  const gain = end.cents - start.cents - net;
  const ratio = invested.gt(0) ? new Decimal(gain).div(invested) : null;
  return {
    from: start.date, to: end.date, startCents: start.cents, endCents: end.cents,
    netFlowCents: net as Centavos, gainCents: gain as Centavos,
    rate: ratio === null ? (gain === 0 ? 0 : null) : ratio.lt(-1) ? null : ratio.toNumber(),
  };
}

/** Último dia do mês de `iso`, deslocado em `offset` meses. */
export function monthEnd(iso: string, offset = 0): string {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) + offset, 0));
  return d.toISOString().slice(0, 10);
}

/**
 * Trechos do período. O começo nunca é puxado para antes dele: se falta o saldo
 * daquela data, vale o primeiro informado depois, e a tela mostra as datas usadas.
 */
export function measurePeriod({ points, flows }: Series, period: Period, todayISO: string): PeriodReturn | null {
  const last = points[points.length - 1];
  if (!last) return null;
  const since = period === 'tudo' ? ''
    : period === 'ano' ? `${Number(todayISO.slice(0, 4)) - 1}-12-31`
      : monthEnd(last.date, period === 'mes' ? -1 : -12);
  const used = points.filter(p => p.date >= since);
  const first = used[0];
  if (!first || used.length < 2) return null;

  const stretches = used.slice(1).map((end, i) => measureStretch(used[i]!, end, flows));
  const sum = (pick: (s: Stretch) => number) => stretches.reduce((total, s) => total + pick(s), 0) as Centavos;
  let factor: Decimal | null = new Decimal(1);
  for (const { rate } of stretches) factor = factor && rate !== null ? factor.times(new Decimal(rate).plus(1)) : null;
  return {
    from: first.date, to: last.date, startCents: first.cents, endCents: last.cents,
    netFlowCents: sum(s => s.netFlowCents), gainCents: sum(s => s.gainCents),
    rate: factor ? factor.minus(1).toNumber() : null,
    stretches,
  };
}

/** Junta investimentos usando só as datas em que todos têm saldo. */
export function mergeSeries(all: readonly Series[]): Series {
  const [first, ...rest] = all;
  if (!first) return { points: [], flows: [] };
  const maps = rest.map(s => new Map(s.points.map(p => [p.date, p.cents])));
  const points = first.points
    .filter(p => maps.every(m => m.has(p.date)))
    .map(p => ({ date: p.date, cents: maps.reduce((sum, m) => sum + m.get(p.date)!, p.cents as number) as Centavos }));
  return { points, flows: all.flatMap(s => s.flows).sort(byDate) };
}

// ─── Aplicações e resgates do extrato sem investimento ligado ─────────────────

const MATCH_DAYS = 5;
/** Aplicação automática do banco (varre o saldo todo dia): não é investimento à parte. */
const AUTOMATIC = /\baplic\w*\s+aut/;

/**
 * Movimentos da conta corrente que falam de aplicação ou resgate e ainda não têm
 * o outro lado num investimento. Estão cobertos quando há um lançamento de mesmo
 * valor no investimento, quando um investimento começou com aquele valor, ou
 * quando são anteriores a um investimento cadastrado com saldo já formado.
 */
export function findUnlinkedMovements(
  transactions: readonly Transaction[], investments: readonly Account[],
): Transaction[] {
  const ids = new Set(investments.map(a => a.id));
  const near = (a: string, b: string) => Math.abs(daysBetween(a, b)) <= MATCH_DAYS;
  const dateOf = (tx: Transaction) => String(tx.date ?? '').slice(0, 10);

  const sides: Flow[] = [];
  for (const tx of transactions) {
    for (const id of ids) {
      const move = accountMove(tx, id);
      if (move && !isResult(tx)) sides.push({ date: dateOf(tx), cents: move.deltaCents as Centavos });
    }
  }
  const openings = investments.filter(a => a.openingDate && a.openingBalance !== undefined);
  const pending: Transaction[] = [];
  const usedOpenings = new Set<string>();

  const movements = transactions
    .filter(tx => (tx.type === 'entrada' || tx.type === 'saida') && !tx.isDeleted && !tx.deletedAt && !tx.cardId
      && !(tx.accountId && ids.has(tx.accountId)) && isInvestmentMovement(tx) && !AUTOMATIC.test(plain(tx.description)))
    .sort((a, b) => dateOf(a).localeCompare(dateOf(b)));
  for (const tx of movements) {
    const date = dateOf(tx);
    const value = getTransactionAbsCentavos(tx);
    const cents = tx.type === 'saida' ? value : -value;
    const side = sides.findIndex(s => s.cents === cents && near(s.date, date));
    if (side >= 0) { sides.splice(side, 1); continue; }
    const opening = openings.find(a => !usedOpenings.has(a.id) && a.openingBalance === cents && near(a.openingDate!, date));
    if (opening) { usedOpenings.add(opening.id); continue; }
    pending.push(tx);
  }
  const formed = openings.filter(a => !usedOpenings.has(a.id)).map(a => a.openingDate!);
  return pending.filter(tx => !formed.some(opening => dateOf(tx) <= opening)).reverse();
}

export const formatRate = (rate: number) =>
  `${rate > 0 ? '+' : rate < 0 ? '−' : ''}${Math.abs(rate * 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}%`;
