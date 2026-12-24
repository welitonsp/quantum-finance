/**
 * monteCarloWorker.ts — Motor Probabilístico Monte Carlo
 * ──────────────────────────────────────────────────────────────────────────────
 * Roda em thread separada. A Main Thread permanece fluída enquanto este worker
 * processa milhares de iterações de simulação de fluxo de caixa.
 *
 * O motor puro (30d / 1 000 sims / seed determinístico) vive em
 * forecastMonteCarlo.ts para ser testável sem contexto Worker.
 */

/// <reference lib="webworker" />

import { runMonteCarloSimulation as runForecast30d } from '../forecastMonteCarlo';
import type { ForecastEvent } from '../forecastMonteCarlo';

// Dedicated Worker global scope
const ctx = self as unknown as DedicatedWorkerGlobalScope;

// ─── Message Contract ────────────────────────────────────────────────────────
export interface DebtPaymentTerm {
  paymentCents: number;
  remainingMonths: number;
  /** Quanto a prestação cai a cada mês (SAC). Ausente = prestação fixa. */
  monthlyDecreaseCents?: number;
}

export interface CardInvoicePayment {
  /** Mês da projeção, contado a partir do próximo mês (1). */
  month: number;
  paymentCents: number;
}

export interface MonteCarloRequest {
  saldoCents:           number;
  receitaMensalCents:   number;
  despesaFixaCents:     number;
  /** Prestações estimadas a partir do mês 1, excluídas de despesaFixaCents. */
  debtPaymentTerms?:    DebtPaymentTerm[];
  /** Faturas futuras líquidas, excluídas de despesaFixaCents. */
  cardInvoicePayments?: CardInvoicePayment[];
  /**
   * Despesas fixas no cartão ainda não lançadas, no mês de vencimento da fatura.
   * Diferente das faturas já devidas, seguem o corte e a inflação do cenário.
   */
  adjustableCardPayments?: CardInvoicePayment[];
  mediaVariavelCents:   number;
  desvioVariavelCents:  number;
  inflacaoBps?:         number;
  corteDespesasBps?:    number;
  aumentoSalarialBps?:  number;
  meses?:               number;
  iteracoes?:           number;
}

export interface MonteCarloChartPoint {
  month:      number;
  p10:        number;
  p50:        number;
  p90:        number;
  coneBase:   number;
  coneHeight: number;
}

export interface MonteCarloSuccess {
  success:                    true;
  chartData:                  MonteCarloChartPoint[];
  /** Percentual de trajetórias sem saldo negativo no início e nos fechamentos mensais. */
  probabilidadeSobrevivencia: number;
  p10Final:                   number;
  p50Final:                   number;
  p90Final:                   number;
  meses:                      number;
}

export interface MonteCarloFailure {
  success: false;
  error:   string;
}

export type MonteCarloResponse = MonteCarloSuccess | MonteCarloFailure;

// ─── Gerador determinístico — evita Math.random em simulações financeiras ────
function makePrng(seed: number): () => number {
  let state = seed % 2147483647;
  if (state <= 0) state += 2147483646;
  return () => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
}

// ─── Gerador Gaussiano — Transformação Box-Muller ────────────────────────────
function gaussianRandom(rnd: () => number): number {
  let u = 0, v = 0;
  while (u === 0) u = rnd();
  while (v === 0) v = rnd();
  return Math.sqrt(-2.0 * Math.log(u)) * Math.cos(2.0 * Math.PI * v);
}

// ─── Motor de Simulação ───────────────────────────────────────────────────────
// Float64 stores every safe integer cent exactly; fail rather than clipping or
// silently accepting an amount outside the canonical monetary representation.
function safeCents(value: number): number {
  if (!Number.isSafeInteger(value)) throw new Error('Simulação fora do intervalo seguro de centavos.');
  return value;
}

// Both monthly interfaces support at most 60 months and request 1,000 paths.
const MAX_MONTHS = 60;
const MAX_ITERATIONS = 1000;

function runMonteCarloSimulation(config: MonteCarloRequest): Omit<MonteCarloSuccess, 'success'> {
  const {
    saldoCents,
    receitaMensalCents,
    despesaFixaCents,
    debtPaymentTerms = [],
    cardInvoicePayments = [],
    adjustableCardPayments = [],
    mediaVariavelCents,
    desvioVariavelCents,
    inflacaoBps        = 500,
    corteDespesasBps   = 0,
    aumentoSalarialBps = 0,
    meses              = 24,
    iteracoes          = 1000,
  } = config;

  // Validate dimensions before allocating arrays or calculating probabilities.
  if (!Number.isInteger(meses) || meses < 1 || meses > MAX_MONTHS) {
    throw new Error('Horizonte inválido: informe de 1 a 60 meses.');
  }
  if (!Number.isInteger(iteracoes) || iteracoes < 1 || iteracoes > MAX_ITERATIONS) {
    throw new Error('Número de iterações inválido: informe de 1 a 1000.');
  }

  for (const amount of [saldoCents, receitaMensalCents, despesaFixaCents, mediaVariavelCents, desvioVariavelCents]) {
    safeCents(amount);
  }
  for (const term of debtPaymentTerms) { safeCents(term.paymentCents); safeCents(term.monthlyDecreaseCents ?? 0); }
  for (const payment of cardInvoicePayments) safeCents(payment.paymentCents);
  for (const payment of adjustableCardPayments) safeCents(payment.paymentCents);

  const corteMultiplier   = 1 - corteDespesasBps   / 10000;
  const salarioMultiplier = 1 + aumentoSalarialBps / 10000;
  const inflacaoMensal    = (inflacaoBps / 10000) / 12;

  const receitaAjustada = safeCents(Math.round(receitaMensalCents * salarioMultiplier));
  const fixedOperatingAdjusted = safeCents(Math.round(despesaFixaCents * corteMultiplier));
  // Parcelas e faturas já assumidas não mudam com os ajustes do cenário.
  const nominalPaymentsByMonth = Array.from({ length: meses }, (_, index) => {
    const month = index + 1;
    const debtCents = debtPaymentTerms.reduce(
      (sum, term) => safeCents(sum + (month <= term.remainingMonths
        ? Math.max(0, term.paymentCents - (term.monthlyDecreaseCents ?? 0) * (month - 1)) : 0)), 0,
    );
    const cardCents = cardInvoicePayments.reduce(
      (sum, payment) => safeCents(sum + (payment.month === month ? payment.paymentCents : 0)), 0,
    );
    return safeCents(debtCents + cardCents);
  });
  // Despesas fixas futuras no cartão: ajustáveis como as demais fixas, mas no
  // mês em que a fatura vence (não no mês da compra).
  const adjustableCardByMonth = Array.from({ length: meses }, (_, index) => adjustableCardPayments.reduce(
    (sum, payment) => safeCents(sum + (payment.month === index + 1 ? payment.paymentCents : 0)), 0,
  ));
  const mediaVarAjust   = safeCents(Math.round(mediaVariavelCents * corteMultiplier));
  const rnd             = makePrng(20260428);

  const paths: Float64Array[] = [];

  for (let i = 0; i < iteracoes; i++) {
    const path = new Float64Array(meses + 1);
    let saldo = saldoCents;
    path[0] = safeCents(saldo);

    for (let m = 1; m <= meses; m++) {
      const infFator = Math.pow(1 + inflacaoMensal, m);
      const despFixaInfl = safeCents(Math.round(fixedOperatingAdjusted * infFator));
      const nominalPayments = nominalPaymentsByMonth[m - 1] ?? 0;
      const cardFixedInfl = safeCents(Math.round((adjustableCardByMonth[m - 1] ?? 0) * corteMultiplier * infFator));
      const mediaVarInfl = safeCents(Math.round(mediaVarAjust * infFator));

      const ruido     = gaussianRandom(rnd);
      const variaveis = safeCents(Math.max(0, Math.round(mediaVarInfl + ruido * desvioVariavelCents)));

      saldo = safeCents(safeCents(safeCents(safeCents(saldo + receitaAjustada) - despFixaInfl - cardFixedInfl) - nominalPayments) - variaveis);
      path[m] = safeCents(saldo);
    }

    paths.push(path);
  }

  const chartData: MonteCarloChartPoint[] = [];
  const sortBuffer = new Float64Array(iteracoes);

  for (let m = 0; m <= meses; m++) {
    for (let i = 0; i < iteracoes; i++) sortBuffer[i] = paths[i]?.[m] ?? 0;
    sortBuffer.sort();

    const idxP10 = Math.floor(iteracoes * 0.10);
    const idxP50 = Math.floor(iteracoes * 0.50);
    const idxP90 = Math.floor(iteracoes * 0.90);

    const p10 = sortBuffer[idxP10] ?? 0;
    const p50 = sortBuffer[idxP50] ?? 0;
    const p90 = sortBuffer[idxP90] ?? 0;

    chartData.push({
      month:      m,
      p10,
      p50,
      p90,
      coneBase:   p10,
      coneHeight: safeCents(Math.max(0, p90 - p10)),
    });
  }

  // Sobrevivência mensal exige saldo não negativo em toda a trajetória,
  // incluindo o saldo inicial. Recuperação posterior não apaga déficit anterior.
  // Saldo zero significa ausência de folga, não dívida. A granularidade é mensal.
  let sobreviveram = 0;
  for (const path of paths) {
    if (path.every(balance => balance >= 0)) sobreviveram++;
  }
  const probabilidadeSobrevivencia = Math.round((sobreviveram / iteracoes) * 100);
  const finalPoint = chartData[meses] ?? { p10: 0, p50: 0, p90: 0 };

  return {
    chartData,
    probabilidadeSobrevivencia,
    p10Final: finalPoint.p10,
    p50Final: finalPoint.p50,
    p90Final: finalPoint.p90,
    meses,
  };
}

// ═══════════════════════════════════════════════════════════════════════════════
// FORECAST MONTE CARLO — contrato 30-day / 1 000 sims / PRNG determinístico
// ═══════════════════════════════════════════════════════════════════════════════

export interface ForecastMonteCarloRequest {
  type:           'forecast';
  jobId:          string;
  currentBalance: number;
  burnRate:       number;       // daily average expense
  expectedIncome: number;       // daily average income
  volatility:     number;       // daily std-dev of expenses
  events?:        ForecastEvent[];
}

export interface ForecastMonteCarloResult {
  type:            'forecast';
  jobId:           string;
  success:         boolean;
  p5:              number;
  p10:             number;
  p50:             number;
  p90:             number;
  p95:             number;
  survivalRate:    number;      // % of sims never negative in 30 days
  ruinProbability: number;      // % of sims negative on some day
  error?:          string;
}

// Delegate to the pure engine — no PRNG / math logic lives here
function runForecastMonteCarlo(
  req: ForecastMonteCarloRequest,
): Omit<ForecastMonteCarloResult, 'type' | 'jobId'> {
  return runForecast30d({
    currentBalance: req.currentBalance,
    burnRate:       req.burnRate,
    expectedIncome: req.expectedIncome,
    volatility:     req.volatility,
    ...(req.events ? { events: req.events } : {}),
  });
}

// ─── Message Handler ─────────────────────────────────────────────────────────

type IncomingMessage = MonteCarloRequest | ForecastMonteCarloRequest;

ctx.onmessage = (event: MessageEvent<IncomingMessage>) => {
  const data = event.data;

  // ── Forecast branch (new, 30-day daily simulation) ─────────────────────────
  if ('type' in data && data.type === 'forecast') {
    const req = data as ForecastMonteCarloRequest;
    try {
      const result   = runForecastMonteCarlo(req);
      const response: ForecastMonteCarloResult = { type: 'forecast', jobId: req.jobId, ...result };
      ctx.postMessage(response);
    } catch (err) {
      const response: ForecastMonteCarloResult = {
        type: 'forecast', jobId: req.jobId, success: false,
        error: err instanceof Error ? err.message : 'Erro no forecast MC.',
        p5: 0, p10: 0, p50: 0, p90: 0, p95: 0,
        survivalRate: 50, ruinProbability: 50,
      };
      ctx.postMessage(response);
    }
    return;
  }

  // ── Legacy branch (SimulationCenter — monthly, multi-year) ─────────────────
  try {
    const result   = runMonteCarloSimulation(data as MonteCarloRequest);
    const response: MonteCarloSuccess = { success: true, ...result };
    ctx.postMessage(response);
  } catch (err) {
    const message  = err instanceof Error ? err.message : 'Erro no engine Monte Carlo.';
    const response: MonteCarloFailure = { success: false, error: message };
    ctx.postMessage(response);
  }
};

export {};
