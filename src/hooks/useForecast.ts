import { useState, useEffect, useMemo } from 'react';
import type { Transaction } from '../shared/types/transaction';
import { forecastFromTimeline } from '../utils/forecastEngine';
import { budgetFlowCents, budgetFlowDirection } from '../utils/transactionUtils';
import type { DailyBalance } from '../lib/cashflowTimeline';
import { fromCentavos } from '../shared/types/money';
import { todayLocalISO } from '../shared/lib/txDate';
import type { ForecastResult, ForecastHealth, ForecastPoint } from '../utils/forecastEngine';
import type { ForecastEvent } from '../features/simulation/forecastMonteCarlo';

// Re-export deterministic types for backward compatibility
export type { ForecastResult, ForecastHealth, ForecastPoint };

// ─── Risk level ───────────────────────────────────────────────────────────────

export type RiskLevel = 'safe' | 'attention' | 'critical';

function getRiskLevel(survivalRate: number): RiskLevel {
  if (survivalRate > 90) return 'safe';
  if (survivalRate >= 70) return 'attention';
  return 'critical';
}

// ─── Insight generator (THETA — deterministic, no external AI) ───────────────

export interface InsightInput {
  survivalRate:     number;
  ruinProbability:  number;
  burnRate:         number;   // daily avg expense
  expectedIncome:   number;   // daily avg income
  balance:          number;   // current balance
  projectedBalance: number;   // Monte Carlo p50
  volatility:       number;   // daily std dev of expenses
}

export function generateInsight(d: InsightInput): string {
  const parts: string[] = [];

  if (d.survivalRate > 90) {
    parts.push('Trajetória segura. Seus gastos estão sob controle.');
  } else if (d.survivalRate >= 70) {
    parts.push('Atenção: seu ritmo atual pode comprometer o saldo.');
  } else {
    parts.push('Risco elevado de o saldo chegar a zero ou ficar negativo.');
  }

  if (d.expectedIncome > 0 && d.burnRate > d.expectedIncome) {
    parts.push('Você está gastando mais do que ganha.');
  }

  if (d.burnRate > 0 && d.volatility / d.burnRate > 0.4) {
    parts.push('Seus gastos são inconsistentes.');
  }

  if (d.balance < 0) {
    parts.push('Seu saldo atual já está negativo.');
  }

  if (d.ruinProbability > 30) {
    parts.push('Alta probabilidade de o saldo chegar a zero ou ficar negativo nos próximos 30 dias.');
  }

  return parts.join(' ');
}

// ─── Monte Carlo input derivation ─────────────────────────────────────────────

interface MCInputs {
  burnRate:       number;
  expectedIncome: number;
  volatility:     number;
}

/**
 * Com `excludeScheduled`, a média diária fica só com o gasto variável: saem os
 * lançamentos de recorrentes, os pagamentos de fatura e as compras no cartão
 * (que só saem da conta na fatura). Esses entram como eventos datados, assim como
 * as contas cadastradas (`isRegisteredBill`, ver `registeredBillPayments`).
 */
export function computeMCInputs(
  transactions: Transaction[],
  now: Date = new Date(),
  opts: { excludeScheduled?: boolean; isRegisteredBill?: ((tx: Transaction) => boolean) | undefined } = {},
): MCInputs {
  const today = todayLocalISO(now);
  // Use UTC only for arithmetic on civil dates, so clock changes do not skip a day.
  const civilDayMs = Date.parse(today);
  const cutoff = new Date(civilDayMs - 30 * 86_400_000).toISOString().slice(0, 10);

  const recent  = transactions.filter(tx =>
    tx.date && tx.date > cutoff && tx.date <= today &&
    !(opts.excludeScheduled && (tx.isRecurring === true || Boolean(tx.cardId) || Boolean(tx.paidInvoiceMonth) || opts.isRegisteredBill?.(tx))),
  );

  const dailyExp = new Map<string, number>();
  const dailyInc = new Map<string, number>();

  for (const tx of recent) {
    if (!tx.date) continue;
    if (tx.value_cents === undefined) continue;
    const v = budgetFlowCents(tx);
    // Transferência entre contas próprias não é gasto nem renda; pagamento de
    // fatura quita compras que já entraram como despesa (não contar duas vezes).
    // Estorno de cartão abate o gasto do dia. Aplicar ou resgatar só muda o dinheiro de lugar.
    const direction = budgetFlowDirection(tx);
    if (direction === 'expense') dailyExp.set(tx.date, (dailyExp.get(tx.date) ?? 0) + v);
    else if (direction === 'income') dailyInc.set(tx.date, (dailyInc.get(tx.date) ?? 0) + v);
  }

  // Build 30-point daily expense vector (0 for empty days)
  const expVals: number[] = [];
  for (let d = 29; d >= 0; d--) {
    const ds = new Date(civilDayMs - d * 86_400_000).toISOString().slice(0, 10);
    expVals.push(dailyExp.get(ds) ?? 0);
  }

  const totalExp       = expVals.reduce((a, b) => a + b, 0);
  const totalInc       = Array.from(dailyInc.values()).reduce((a, b) => a + b, 0);
  const burnRateCents       = Math.round(totalExp / 30);
  const expectedIncomeCents = Math.round(totalInc / 30);

  // Population std dev of daily expenses
  const variance   = expVals.reduce((acc, v) => acc + (v - burnRateCents) ** 2, 0) / 30;
  const volatilityCents = Math.round(Math.sqrt(variance));

  return {
    burnRate:       fromCentavos(burnRateCents),
    expectedIncome: fromCentavos(expectedIncomeCents),
    volatility:     fromCentavos(volatilityCents),
  };
}

// ─── Types ────────────────────────────────────────────────────────────────────

interface MCStats {
  p5:              number;
  p10:             number;
  p50:             number;
  p90:             number;
  p95:             number;
  survivalRate:    number;
  ruinProbability: number;
  riskLevel:       RiskLevel;
  insight:         string;
  mcLoading:       boolean;
  mcError:         boolean;
}

export interface UseForecastResult extends ForecastResult {
  p5:              number;
  p10:             number;
  p50:             number;
  p90:             number;
  p95:             number;
  survivalRate:    number;
  ruinProbability: number;
  riskLevel:       RiskLevel;
  insight:         string;
  mcLoading:       boolean;
  mcError:         boolean;
  burnRate:        number;
  expectedIncome:  number;
  volatility:      number;
}

const DEFAULT_MC: MCStats = {
  p5: 0, p10: 0, p50: 0, p90: 0, p95: 0,
  survivalRate:    50,
  ruinProbability: 50,
  riskLevel:       'attention',
  insight:         '',
  mcLoading:       true,
  mcError:         false,
};

// ─── Worker message shapes (local — avoids importing from worker context) ─────

interface WorkerRequest {
  type:           'forecast';
  jobId:          string;
  currentBalance: number;
  burnRate:       number;
  expectedIncome: number;
  volatility:     number;
  events?:        ForecastEvent[];
}

interface WorkerResponse {
  type:            'forecast';
  jobId:           string;
  success:         boolean;
  p5:              number;
  p10:             number;
  p50:             number;
  p90:             number;
  p95:             number;
  survivalRate:    number;
  ruinProbability: number;
}

// ─── Hook ─────────────────────────────────────────────────────────────────────

/**
 * Combines the dated cash projection (`computeCashflowTimeline`, the same engine as
 * the Timeline page, so both screens show the same balance) with an
 * async Monte Carlo simulation (1 000 paths × 30 days) running in a Web Worker.
 *
 * Only changed simulation inputs restart the debounced Worker. Cancel obsolete
 * jobs and never expose a previous job's statistics for new inputs.
 */
export function useForecast(
  transactions: Transaction[],
  currentBalance: number,
  /** Próximos 30 dias, de `computeCashflowTimeline`. */
  timeline: readonly DailyBalance[],
  /** Eventos datados (recorrentes, faturas). Presentes → a média diária fica só com o variável. */
  events?: ForecastEvent[],
  enabled = true,
  isRegisteredBill?: (tx: Transaction) => boolean,
): UseForecastResult {
  const deterministic = useMemo(
    () => forecastFromTimeline(enabled ? timeline : [], enabled ? currentBalance : 0),
    [timeline, currentBalance, enabled],
  );

  const hasEvents = events !== undefined;
  const { burnRate, expectedIncome, volatility } = useMemo(
    () => computeMCInputs(enabled ? transactions : [], new Date(), { excludeScheduled: hasEvents, isRegisteredBill }),
    [transactions, hasEvents, enabled, isRegisteredBill],
  );
  // Compare only the data sent to the Worker, not arrays recreated by callers.
  const eventsKey = events ? JSON.stringify(events.map(({ day, amount }) => ({ day, amount }))) : '';
  const input = useMemo(() => ({
    currentBalance, burnRate, expectedIncome, volatility,
    ...(eventsKey ? { events: JSON.parse(eventsKey) as ForecastEvent[] } : {}),
  }), [currentBalance, burnRate, expectedIncome, volatility, eventsKey]);

  const [settled, setSettled] = useState<{ input: typeof input; stats: MCStats } | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    let worker: Worker | undefined;
    const stopWorker = () => {
      worker?.terminate();
      worker = undefined;
    };
    const finish = (stats: MCStats) => {
      if (!active) return;
      active = false;
      stopWorker();
      setSettled({ input, stats });
    };
    const unavailable = () => finish({ ...DEFAULT_MC, mcLoading: false, mcError: true });

    const timer = setTimeout(() => {
      try {
        worker = new Worker(
          new URL('../features/simulation/workers/monteCarloWorker.ts', import.meta.url),
          { type: 'module' },
        );
        // A dedicated worker handles exactly one request.
        const jobId = 'forecast';
        worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
          const data = event.data;
          if (!active || data.type !== 'forecast' || data.jobId !== jobId) return;
          if (!data.success || ![data.p5, data.p10, data.p50, data.p90, data.p95, data.survivalRate, data.ruinProbability].every(Number.isFinite) ||
              data.survivalRate < 0 || data.survivalRate > 100 || data.ruinProbability !== 100 - data.survivalRate ||
              !(data.p5 <= data.p10 && data.p10 <= data.p50 && data.p50 <= data.p90 && data.p90 <= data.p95)) {
            unavailable();
            return;
          }
          finish({
            p5: data.p5, p10: data.p10, p50: data.p50, p90: data.p90, p95: data.p95,
            survivalRate: data.survivalRate,
            ruinProbability: data.ruinProbability,
            riskLevel: getRiskLevel(data.survivalRate),
            insight: generateInsight({
              survivalRate: data.survivalRate,
              ruinProbability: data.ruinProbability,
              burnRate: input.burnRate,
              expectedIncome: input.expectedIncome,
              balance: input.currentBalance,
              projectedBalance: data.p50,
              volatility: input.volatility,
            }),
            mcLoading: false,
            mcError: false,
          });
        };
        worker.onerror = unavailable;
        worker.onmessageerror = unavailable;

        const request: WorkerRequest = { type: 'forecast', jobId, ...input };
        worker.postMessage(request);
      } catch {
        unavailable();
      }
    }, 400);

    return () => {
      active = false;
      clearTimeout(timer);
      stopWorker();
    };
  }, [input, enabled]);

  return {
    ...deterministic,
    ...(enabled && settled?.input === input ? settled.stats : DEFAULT_MC),
    burnRate,
    expectedIncome,
    volatility,
  };
}
