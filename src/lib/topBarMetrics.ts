import type { Transaction } from '../shared/types/transaction';
import { computeBurnRate } from './burnRate';

/**
 * Números da barra do topo (Dias p/ zero, Liberdade diária, Burn rate), em centavos.
 *
 * A versão antiga somava só os lançamentos carregados na tela (janela de 500),
 * sem o saldo de abertura das contas, e dividia o gasto de qualquer mês pelo
 * dia de hoje: com R$ 45 mil em caixa mostrava "7 dias p/ zero" e, em outubro,
 * "13% do mês". Agora:
 * - o saldo é o mesmo do card "Saldo em Caixa" (vem pronto, `saldoCents`);
 * - Dias p/ zero e Liberdade diária olham para HOJE (ritmo do mês corrente, ou
 *   a média dos 3 meses anteriores nos primeiros dias), qualquer que seja o mês
 *   escolhido no topo;
 * - o Burn rate é do mês escolhido: mês fechado usa o total dividido pelos dias
 *   do mês e mostra 100% do mês; mês futuro não tem ritmo.
 */
export interface TopBarMetrics {
  /** Dias até o saldo zerar no ritmo de hoje. Infinity = sem gasto; null = sem saldo conhecido. */
  diasParaZero: number | null;
  /** Saldo dividido pelos dias que faltam no mês corrente. */
  liberdadeDiariaCents: number | null;
  /** Gasto médio por dia no mês escolhido. */
  burnRateCents: number;
  /** Quanto do mês escolhido já passou (0–100). */
  percentDoMes: number;
}

type Day = { y: number; m: number; d: number };

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function computeTopBarMetrics(
  transactions: readonly Transaction[],
  saldoCents: number | null,
  viewMonth: number,
  viewYear: number,
  today: Day,
): TopBarMetrics {
  const view = computeBurnRate(transactions, viewMonth, viewYear, today);
  const viewIdx = viewYear * 12 + viewMonth;
  const nowIdx = today.y * 12 + today.m;
  const percentDoMes = viewIdx < nowIdx
    ? 100
    : viewIdx > nowIdx
      ? 0
      : Math.round((today.d / daysInMonth(today.y, today.m)) * 100);

  const ritmoHoje = computeBurnRate(transactions, today.m, today.y, today).ritmoDiarioCents;
  let diasParaZero: number | null = null;
  let liberdadeDiariaCents: number | null = null;
  if (saldoCents !== null && Number.isFinite(saldoCents)) {
    if (ritmoHoje > 0) diasParaZero = saldoCents <= 0 ? 0 : Math.floor(saldoCents / ritmoHoje);
    else if (saldoCents > 0) diasParaZero = Infinity;
    const restantes = Math.max(daysInMonth(today.y, today.m) - today.d, 1);
    liberdadeDiariaCents = Math.round(saldoCents / restantes);
  }

  return {
    diasParaZero,
    liberdadeDiariaCents,
    burnRateCents: view.base === 'futuro' ? 0 : view.ritmoDiarioCents,
    percentDoMes,
  };
}
