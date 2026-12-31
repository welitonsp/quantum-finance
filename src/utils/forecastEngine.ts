// Resumo da projeção diária do caixa para os cartões de 30 dias.
// A conta é uma só: `computeCashflowTimeline`. Antes havia aqui um segundo motor, que
// tomava por «recorrente» qualquer descrição repetida duas vezes (pagamento de fatura,
// compra no cartão, transferência) e jogava o salário fora como valor atípico: a tela
// mostrava saldo negativo ao lado de uma simulação sempre positiva.
import { fromCentavos, toCentavos } from '../shared/types/money';
import type { DailyBalance } from '../lib/cashflowTimeline';

export type ForecastHealth = 'good' | 'warning' | 'danger';

export interface ForecastPoint {
  date:    string; // YYYY-MM-DD
  balance: number;
}

export interface ForecastResult {
  points:       ForecastPoint[];
  finalBalance: number;
  minBalance:   number;
  health:       ForecastHealth;
}

/** Saldo no último dia, o menor saldo no caminho e a saúde da projeção. */
export function forecastFromTimeline(timeline: readonly DailyBalance[], currentBalance: number): ForecastResult {
  const current: number = toCentavos(currentBalance);
  const final: number = timeline[timeline.length - 1]?.balanceCents ?? current;
  const min = timeline.reduce((lowest: number, day) => Math.min(lowest, day.balanceCents), current);
  return {
    points:       timeline.map(day => ({ date: day.date, balance: fromCentavos(day.balanceCents) })),
    finalBalance: fromCentavos(final),
    minBalance:   fromCentavos(min),
    // Sem projeção não há o que alertar, mesmo com o saldo de hoje negativo (o saldo já aparece na tela).
    health: timeline.length === 0 ? 'good' : min < 0 ? 'danger' : final >= current ? 'good' : 'warning',
  };
}
