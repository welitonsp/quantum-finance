import type { Transaction } from '../shared/types/transaction';
import { budgetFlowCents, isCardPixBridge, isCardRefund, isConsumptionExpense, isIncome } from '../utils/transactionUtils';

/**
 * Ritmo de gasto do mês e projeção até o fim do mês (centavos inteiros).
 *
 * Correções em relação à conta antiga do Quantum AI:
 * - Data lida como texto YYYY-MM-DD: `new Date('2026-12-01')` é meia-noite
 *   UTC, que no Brasil ainda é dia 30/11 — o lançamento do dia 1º caía no mês
 *   anterior.
 * - Só gasto de consumo: pagamento de fatura não conta (a compra no cartão já
 *   contou) e transferência também não.
 * - Lançamento com data futura (parcela agendada) não entra no "gasto até hoje".
 * - Mês passado usa o total real; mês futuro não projeta.
 * - Nos primeiros dias do mês (menos de MIN_DAYS), extrapolar 2 dias por 31
 *   dava projeções absurdas; usa a média diária dos 3 meses anteriores
 *   quando houver histórico.
 */
export const MIN_DAYS_FOR_OWN_PACE = 7;

export interface BurnRate {
  gastoAteHojeCents: number;
  receitasMesCents: number;
  ritmoDiarioCents: number;
  projecaoFimMesCents: number;
  saldoProjetadoCents: number;
  diasRestantes: number;
  /** 'mes' = ritmo do próprio mês; 'historico' = média dos 3 meses anteriores. */
  base: 'mes' | 'historico' | 'fechado' | 'futuro';
}

function ym(dateStr: string | undefined): { y: number; m: number; d: number } | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr ?? '');
  if (!m) return null;
  return { y: Number(m[1]), m: Number(m[2]), d: Number(m[3]) };
}

function daysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function monthIndex(y: number, m: number): number { return y * 12 + (m - 1); }

export function computeBurnRate(
  transactions: readonly Transaction[],
  month: number,
  year: number,
  today: { y: number; m: number; d: number },
): BurnRate {
  const target = monthIndex(year, month);
  const now = monthIndex(today.y, today.m);
  const dim = daysInMonth(year, month);
  const elapsed = target < now ? dim : target > now ? 0 : today.d;

  let gasto = 0;
  let receitas = 0;
  let hist = 0;
  const histMonths = new Set<number>();

  for (const tx of transactions) {
    const p = ym(tx.date as string | undefined);
    if (!p || isCardPixBridge(tx)) continue;
    const idx = monthIndex(p.y, p.m);
    const cents = budgetFlowCents(tx);
    const spending = isConsumptionExpense(tx) || isCardRefund(tx);
    if (idx === target) {
      if (target === now && p.d > today.d) continue; // agendado, ainda não aconteceu
      if (spending) gasto += cents;
      else if (isIncome(tx.type)) receitas += cents;
    } else if (idx < target && idx >= target - 3 && spending) {
      hist += cents;
      histMonths.add(idx);
    }
  }

  if (target > now) {
    return { gastoAteHojeCents: 0, receitasMesCents: receitas, ritmoDiarioCents: 0, projecaoFimMesCents: 0,
      saldoProjetadoCents: receitas, diasRestantes: dim, base: 'futuro' };
  }
  if (target < now) {
    const ritmo = Math.round(gasto / dim);
    return { gastoAteHojeCents: gasto, receitasMesCents: receitas, ritmoDiarioCents: ritmo, projecaoFimMesCents: gasto,
      saldoProjetadoCents: receitas - gasto, diasRestantes: 0, base: 'fechado' };
  }

  const restantes = dim - elapsed;
  let ritmo: number;
  let base: BurnRate['base'];
  if (elapsed < MIN_DAYS_FOR_OWN_PACE && histMonths.size > 0) {
    let histDays = 0;
    for (const idx of histMonths) histDays += daysInMonth(Math.floor(idx / 12), (idx % 12) + 1);
    ritmo = Math.round(hist / histDays);
    base = 'historico';
  } else {
    ritmo = elapsed > 0 ? Math.round(gasto / elapsed) : 0;
    base = 'mes';
  }
  const projecao = gasto + ritmo * restantes;
  return { gastoAteHojeCents: gasto, receitasMesCents: receitas, ritmoDiarioCents: ritmo, projecaoFimMesCents: projecao,
    saldoProjetadoCents: receitas - projecao, diasRestantes: restantes, base };
}

/** Hoje no fuso do aparelho, sem passar por UTC. */
export function localToday(now: Date = new Date()): { y: number; m: number; d: number } {
  return { y: now.getFullYear(), m: now.getMonth() + 1, d: now.getDate() };
}
