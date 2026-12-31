/**
 * insightsEngine.ts — Motor puro de insights financeiros.
 *
 * Zero React · Zero Firebase · Zero I/O.
 * Toda lógica extraída dos widgets existentes, sem alteração de algoritmos.
 *
 * Regras invioláveis:
 * - Nunca usar parseFloat / Math.round(x*100) / toFixed para dinheiro.
 * - Operar em centavos (Centavos). fromCentavos só para display, nunca para acumular.
 * - Datas: split('-').map(Number) — nunca new Date(string) para parse de YYYY-MM-DD.
 */

import type { Transaction, Account } from '../shared/types/transaction';
import { type Centavos, fromCentavos } from '../shared/types/money';
import { budgetFlowCents, isCardPixBridge, isCardRefund, isInvestmentMovement, isInvoicePayment } from '../utils/transactionUtils';
import Decimal from 'decimal.js';

// ─── Context ──────────────────────────────────────────────────────────────────

export interface InsightContext {
  transactions: Transaction[];
  accounts:     Account[];
  /** YYYY-MM-DD — injetado para testabilidade */
  today:        string;
  /** YYYY-MM */
  currentMonth: string;
  /**
   * Soma das faturas abertas de todos os cartões de crédito em centavos
   * inteiros (fonte: useCreditCards.totalFaturaCents).
   * Subtraída do net worth como passivo corrente.
   */
  cardOpenInvoicesCents?: Centavos;
  /**
   * Soma de parcelas futuras já contratadas em centavos inteiros.
   * Informativo: exibida como "compromissos futuros" — não reduz o net worth
   * diretamente, pois as parcelas já constam em transações futuras.
   */
  futureInstallmentsCents?: Centavos;
  /**
   * Receitas recorrentes que ainda caem no mês corrente e não estão nos
   * lançamentos (ver `pendingRecurringIncomeCents`). Somadas só à projeção.
   */
  pendingRecurringIncomeCents?: Centavos | undefined;
}

// ─── Result types ─────────────────────────────────────────────────────────────

export interface AnomalyResult {
  category:     string;
  currentCents: Centavos;
  avgCents:     Centavos;
  /** Percentual acima (ou abaixo) da média; pode ser negativo */
  deltaPct:     number;
  severity:     'low' | 'medium' | 'high';
}

export interface ForecastResult {
  projectedBalanceCents:  Centavos;
  projectedIncomeCents:   Centavos;
  projectedExpenseCents:  Centavos;
  daysRemaining:          number;
}

export interface KPIResult {
  netWorthCents:       Centavos;
  monthlyIncomeCents:  Centavos;
  monthlyExpenseCents: Centavos;
  savingsRatePct:      number;
}

// ─── Internal helpers ─────────────────────────────────────────────────────────

function isExpenseTx(tx: Transaction): boolean {
  return tx.type === 'saida' || tx.type === 'despesa';
}

function isIncomeTx(tx: Transaction): boolean {
  return (tx.type === 'entrada' || tx.type === 'receita') && !isCardRefund(tx) && !isCardPixBridge(tx) && !isInvestmentMovement(tx);
}

/** Consumo, sem aplicação nem resgate, com o estorno de cartão abatendo (some com budgetFlowCents). */
function isConsumptionExpenseTx(tx: Transaction): boolean {
  return isCardRefund(tx) || (isExpenseTx(tx) && !isInvoicePayment(tx) && !isCardPixBridge(tx) && !isInvestmentMovement(tx));
}

/** Parse YYYY-MM-DD sem usar new Date(string) para evitar timezone bugs */
function parseDateParts(dateStr: string): { y: number; m: number; d: number } | null {
  const parts = dateStr.split('-').map(Number);
  if (parts.length < 3) return null;
  const [y, m, d] = parts as [number, number, number];
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return null;
  return { y, m, d };
}

// Compara o dia civil sem converter lançamentos para UTC.
function isAfterDay(
  date: NonNullable<ReturnType<typeof parseDateParts>>,
  cutoff: ReturnType<typeof parseDateParts>,
): boolean {
  if (!cutoff) return false;
  if (date.y !== cutoff.y) return date.y > cutoff.y;
  if (date.m !== cutoff.m) return date.m > cutoff.m;
  return date.d > cutoff.d;
}

/** Retorna o número de dias no mês (month = 1-12) */
function daysInMonth(year: number, month: number): number {
  // Dia 0 do próximo mês = último dia do mês atual
  return new Date(year, month, 0).getDate();
}

// ─── computeAnomalies ─────────────────────────────────────────────────────────
// Conta única de «gasto acima do normal»: Hoje, Saúde, Metas, Copiloto e Quantum AI
// leem daqui. Antes cada tela tinha a sua média, e a mesma categoria aparecia com três
// percentuais diferentes.

const ANOMALY_THRESHOLD_PCT = 25;
/** Diferença menor que R$ 30 não é alerta, por maior que seja o percentual. */
const ANOMALY_MIN_DIFF_CENTS = 3000;
/** Meses anteriores ao atual usados na média de anomalias. */
const ANOMALY_WINDOW_MONTHS = 6;

/**
 * Detecta categorias com gasto no mês corrente acima do limiar em relação
 * à média dos meses históricos.
 *
 * Vem primeiro a maior diferença em dinheiro: 6.000% sobre uma média de R$ 4 não
 * pode passar na frente de R$ 900 a mais no mercado.
 */
export function computeAnomalies(ctx: InsightContext): AnomalyResult[] {
  const { transactions, currentMonth, today } = ctx;
  const cutoff = parseDateParts(today);
  const [curY, curM] = currentMonth.split('-').map(Number) as [number, number];

  // Separar transações do mês corrente vs. históricas
  const currentTxs:    Transaction[] = [];
  const historicalTxs: Transaction[] = [];

  for (const tx of transactions) {
    if (!tx.date) continue;
    const parts = parseDateParts(tx.date);
    if (!parts || isAfterDay(parts, cutoff)) continue;
    const { y, m } = parts;
    if (y === curY && m === curM) {
      currentTxs.push(tx);
    } else if (y < curY || (y === curY && m < curM)) {
      historicalTxs.push(tx);
    }
  }

  if (historicalTxs.filter(isConsumptionExpenseTx).length < 5) return [];

  // Janela: os últimos 6 meses antes do atual em que houve algum lançamento.
  // Mês ativo sem gasto numa categoria conta como ZERO na média dela (antes a
  // média só olhava os meses com gasto e ficava inflada).
  const windowKeys = new Set<string>();
  for (let i = 1; i <= ANOMALY_WINDOW_MONTHS; i++) {
    const d = new Date(curY, curM - 1 - i, 1);
    windowKeys.add(`${d.getFullYear()}-${d.getMonth() + 1}`);
  }
  const activeMonths = new Set<string>();
  const byMonth: Record<string, Record<string, number>> = {};
  for (const tx of historicalTxs) {
    const parts = parseDateParts(tx.date!);
    if (!parts) continue;
    const key = `${parts.y}-${parts.m}`;
    if (!windowKeys.has(key)) continue;
    activeMonths.add(key);
    if (!isConsumptionExpenseTx(tx)) continue;
    if (!byMonth[key]) byMonth[key] = {};
    const cat = tx.category ?? 'Outros';
    byMonth[key]![cat] = (byMonth[key]![cat] ?? 0) + budgetFlowCents(tx);
  }

  const monthCount = activeMonths.size;
  if (monthCount === 0) return [];

  // Média por categoria (centavos inteiros), dividindo por TODOS os meses ativos
  const sumByCat: Record<string, number> = {};
  for (const m of Object.values(byMonth)) {
    for (const [cat, val] of Object.entries(m)) {
      sumByCat[cat] = (sumByCat[cat] ?? 0) + val;
    }
  }
  const avgByCat: Record<string, Centavos> = {};
  for (const [cat, sum] of Object.entries(sumByCat)) {
    avgByCat[cat] = Math.round(sum / monthCount) as Centavos;
  }

  // Totais do mês corrente por categoria (centavos)
  const currentByCat: Record<string, number> = {};
  for (const tx of currentTxs) {
    if (!isConsumptionExpenseTx(tx)) continue;
    const cat = tx.category ?? 'Outros';
    currentByCat[cat] = (currentByCat[cat] ?? 0) + budgetFlowCents(tx);
  }

  const results: AnomalyResult[] = [];
  for (const [cat, currentRaw] of Object.entries(currentByCat)) {
    const avg = avgByCat[cat] ?? (0 as Centavos);
    if (avg <= 0) continue;
    const deltaPct = Math.round(((currentRaw - avg) / avg) * 100);
    if (Math.abs(deltaPct) < ANOMALY_THRESHOLD_PCT || Math.abs(currentRaw - avg) < ANOMALY_MIN_DIFF_CENTS) continue;

    const absDelta = Math.abs(deltaPct);
    const severity: AnomalyResult['severity'] =
      absDelta >= 75 ? 'high' :
      absDelta >= 40 ? 'medium' :
      'low';

    results.push({
      category:     cat,
      currentCents: currentRaw as Centavos,
      avgCents:     avg,
      deltaPct,
      severity,
    });
  }

  return results.sort((a, b) => Math.abs(b.currentCents - b.avgCents) - Math.abs(a.currentCents - a.avgCents));
}

// ─── computeForecast ──────────────────────────────────────────────────────────
// Projeção linear pelo gasto realizado, com piso de despesas já agendadas.

/**
 * Projeta receita, despesa e saldo até o fim do mês corrente.
 *
 * Gastos agendados não aceleram o ritmo histórico; cobrem o restante do mês
 * quando ultrapassam a extrapolação, sem somar as duas estimativas.
 */
export function computeForecast(ctx: InsightContext): ForecastResult {
  const { transactions, currentMonth, today } = ctx;
  const [curY, curM] = currentMonth.split('-').map(Number) as [number, number];

  const todayParts = parseDateParts(today);
  const daysPassed = todayParts ? Math.max(todayParts.d, 1) : 1;
  const totalDays  = daysInMonth(curY, curM);
  const daysRemaining = totalDays - daysPassed;

  let incomeCents  = new Decimal(0);
  let realizedExpenseCents = new Decimal(0);
  let scheduledExpenseCents = new Decimal(0);

  for (const tx of transactions) {
    if (!tx.date) continue;
    const parts = parseDateParts(tx.date);
    if (!parts || parts.y !== curY || parts.m !== curM) continue;

    const abs = new Decimal(budgetFlowCents(tx));
    if (isIncomeTx(tx)) {
      incomeCents = incomeCents.plus(abs);
    } else if (isConsumptionExpenseTx(tx)) {
      if (isAfterDay(parts, todayParts)) scheduledExpenseCents = scheduledExpenseCents.plus(abs);
      else realizedExpenseCents = realizedExpenseCents.plus(abs);
    }
  }

  // Burn rate diário → projeção de despesa extra até o fim do mês
  const dailyBurnCents      = realizedExpenseCents.dividedBy(daysPassed);
  const projectedExtraSpend = Decimal.max(dailyBurnCents.times(daysRemaining), scheduledExpenseCents);
  const projectedExpense    = realizedExpenseCents.plus(projectedExtraSpend);
  const projectedIncome     = incomeCents.plus(ctx.pendingRecurringIncomeCents ?? 0);
  const projectedBalance    = projectedIncome.minus(projectedExpense);

  return {
    projectedBalanceCents:  projectedBalance.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    projectedIncomeCents:   projectedIncome.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    projectedExpenseCents:  projectedExpense.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    daysRemaining,
  };
}

// ─── computeKPIs ─────────────────────────────────────────────────────────────
// Net worth = soma de saldos de contas de ativos − passivos

/**
 * KPIs simples do mês corrente.
 *
 * - netWorthCents: ativos − passivos de contas − faturas abertas de cartões (ctx.cardOpenInvoicesCents).
 * - monthlyIncomeCents / monthlyExpenseCents: transações do mês corrente até hoje.
 * - savingsRatePct: (receita − despesa) / receita × 100.
 */
export function computeKPIs(ctx: InsightContext): KPIResult {
  const { transactions, accounts, currentMonth, today, cardOpenInvoicesCents } = ctx;
  const [curY, curM] = currentMonth.split('-').map(Number) as [number, number];

  // Net worth das contas
  let assetsCents      = new Decimal(0);
  let liabilitiesCents = new Decimal(0);

  for (const acc of accounts) {
    const val = new Decimal(acc.balance ?? 0);
    if (['corrente', 'poupanca', 'investimento'].includes(acc.type)) {
      assetsCents = assetsCents.plus(val);
    } else if (['cartao', 'divida'].includes(acc.type)) {
      liabilitiesCents = liabilitiesCents.plus(val.abs());
    }
  }

  // Faturas abertas de cartões de crédito reduzem o patrimônio líquido
  if (cardOpenInvoicesCents && Number.isFinite(cardOpenInvoicesCents) && cardOpenInvoicesCents > 0) {
    liabilitiesCents = liabilitiesCents.plus(new Decimal(cardOpenInvoicesCents));
  }

  const netWorthCents = assetsCents.minus(liabilitiesCents);

  // Receita e despesa realizadas no mês corrente, até o dia civil atual.
  const cutoff = parseDateParts(today);
  let incomeCents  = new Decimal(0);
  let expenseCents = new Decimal(0);

  for (const tx of transactions) {
    if (!tx.date) continue;
    const parts = parseDateParts(tx.date);
    if (!parts || parts.y !== curY || parts.m !== curM || isAfterDay(parts, cutoff)) continue;

    const abs = new Decimal(budgetFlowCents(tx));
    if (isIncomeTx(tx))                  incomeCents  = incomeCents.plus(abs);
    else if (isConsumptionExpenseTx(tx)) expenseCents = expenseCents.plus(abs);
  }

  const savingsRatePct = incomeCents.greaterThan(0)
    ? incomeCents.minus(expenseCents).dividedBy(incomeCents).times(100)
        .toDecimalPlaces(2).toNumber()
    : 0;

  return {
    netWorthCents:       netWorthCents.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    monthlyIncomeCents:  incomeCents.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    monthlyExpenseCents: expenseCents.toDecimalPlaces(0, Decimal.ROUND_FLOOR).toNumber() as Centavos,
    savingsRatePct,
  };
}

// Re-export money helper para uso conveniente nos widgets
export { fromCentavos };
