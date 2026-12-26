/**
 * cardInsights.ts — Limite e datas do cartão. Motor puro, centavos inteiros.
 * O gasto por categoria e por loja fica em cardSpending.ts.
 *
 * Referências: cores de uso do limite verde/amarelo/vermelho (Copilot) e
 * melhor dia de compra = dia do fechamento (Nubank).
 */
import { closedInvoiceDueDate, invoiceCompetenciaForDate } from './cardProjection';

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function clampedDate(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = Math.min(day, new Date(y, m, 0).getDate());
  return `${ym}-${String(d).padStart(2, '0')}`;
}

/** Dias corridos de `from` até `to` (datas AAAA-MM-DD, sem fuso). */
export function daysBetween(fromISO: string, toISO: string): number {
  const a = Date.UTC(Number(fromISO.slice(0, 4)), Number(fromISO.slice(5, 7)) - 1, Number(fromISO.slice(8, 10)));
  const b = Date.UTC(Number(toISO.slice(0, 4)), Number(toISO.slice(5, 7)) - 1, Number(toISO.slice(8, 10)));
  return Math.round((b - a) / 86400000);
}

/** Variação em % (inteiro) de `base` para `value`; null sem base positiva. */
export function changePct(value: number, base: number | null): number | null {
  if (base === null || base <= 0) return null;
  return Math.round(((value - base) * 100) / base);
}

// ─── Lote B: limite e datas ──────────────────────────────────────────────────

export type LimitLevel = 'baixo' | 'medio' | 'alto';

export interface CardLimitAndDates {
  usedCents: number;
  limitCents: number;
  /** Uso do limite, 0–100+ (inteiro; pode passar de 100). */
  usedPct: number;
  /** Até 33% baixo, até 89% médio, 90% ou mais alto (faixas do Copilot). */
  level: LimitLevel;
  availableCents: number;
  /** Próximo fechamento (hoje incluído) e quantos dias faltam. */
  closingDateISO: string;
  daysToClosing: number;
  /** Próximo vencimento a pagar e quantos dias faltam. */
  dueDateISO: string;
  daysToDue: number;
  /** Dia do fechamento: comprando nele, a compra só vence na fatura seguinte. */
  bestDay: number;
  /** Vencimento de quem compra no próximo melhor dia. */
  bestDayDueISO: string;
}

export interface LimitInput {
  limitCents: number;
  /** Fatura fechada a pagar + fatura atual + parcelas futuras. */
  openTotalCents: number;
  closingDay: number;
  dueDay: number;
  /** Vencimento da fatura fechada ainda a pagar, quando há. */
  closedDueDateISO?: string | null;
}

export function limitLevel(pct: number): LimitLevel {
  if (pct >= 90) return 'alto';
  if (pct > 33) return 'medio';
  return 'baixo';
}

export function cardLimitAndDates(input: LimitInput, todayISO: string): CardLimitAndDates {
  const today = todayISO.slice(0, 10);
  const { limitCents, openTotalCents, closingDay, dueDay } = input;
  const usedPct = limitCents > 0 ? Math.round((openTotalCents * 100) / limitCents) : 0;

  // Fatura atual: a janela que contém hoje fecha no mês seguinte ao início.
  const current = invoiceCompetenciaForDate(today, closingDay);
  const closingDateISO = clampedDate(shiftMonth(current, 1), closingDay);
  const currentDueISO = closedInvoiceDueDate(shiftMonth(current, 1), closingDay, dueDay);
  const closedDue = input.closedDueDateISO && input.closedDueDateISO >= today ? input.closedDueDateISO : null;
  const dueDateISO = closedDue ?? currentDueISO;
  // Compra no dia do fechamento já cai na fatura seguinte.
  const bestDayDueISO = closedInvoiceDueDate(shiftMonth(current, 2), closingDay, dueDay);

  return {
    usedCents: openTotalCents,
    limitCents,
    usedPct,
    level: limitLevel(usedPct),
    availableCents: Math.max(0, limitCents - openTotalCents),
    closingDateISO,
    daysToClosing: daysBetween(today, closingDateISO),
    dueDateISO,
    daysToDue: daysBetween(today, dueDateISO),
    // Fechamento 29–31 num mês curto cai no último dia: o melhor dia segue a data real.
    bestDay: Number(closingDateISO.slice(8, 10)),
    bestDayDueISO,
  };
}
