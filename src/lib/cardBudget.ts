// src/lib/cardBudget.ts
// Orçamento por categoria visto do cartão (lote C). Ideias do Itaú Controle de
// Gastos (limite por categoria com barra e aviso, mostrando o gasto anterior ao
// definir), YNAB e Monarch (o cartão gasta do orçamento da categoria) e Copilot
// (cores por faixa). Usa os orçamentos mensais que o app já tem: o mês é o do
// calendário, e o gasto conta todas as contas, com a parte do cartão à parte.
import type { Transaction } from '../shared/types/transaction';
import { getTransactionAbsCentavos, isConsumptionExpense, isIncome } from '../utils/transactionUtils';

export type BudgetLevel = 'ok' | 'atencao' | 'estourou';

export interface CardBudgetLine {
  category: string;
  targetCents: number;
  /** Gasto do mês na categoria, em todas as contas e cartões. */
  spentCents: number;
  /** Parte do gasto que foi neste cartão. */
  cardCents: number;
  /** Projeção para o fim do mês (só no mês corrente). */
  projectedCents: number;
  usedPct: number;
  level: BudgetLevel;
}

export interface CardBudgetSuggestion {
  category: string;
  /** Média mensal do gasto da categoria nos meses olhados. */
  averageCents: number;
  /** Parte média que foi neste cartão. */
  cardAverageCents: number;
  /** Média + 10%, arredondada para cima em R$ 10. */
  suggestedCents: number;
  months: number;
}

export interface CardBudgetSummary {
  month: string;
  lines: CardBudgetLine[];
  suggestions: CardBudgetSuggestion[];
}

interface BudgetInput {
  category: string;
  month: string;
  targetAmountCents: number;
  /** Limite com a sobra do mês anterior; sem ela, vale targetAmountCents. */
  limitCents?: number;
}

const norm = (s: string | undefined) => (s ?? '').trim().toLowerCase();

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function daysInMonth(ym: string): number {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

/** Gasto que conta para orçamento (sem pagamento de fatura nem investimento); estorno no cartão abate. */
function signedSpend(tx: Transaction): number {
  if (tx.isDeleted || tx.deletedAt) return 0;
  if (isConsumptionExpense(tx)) return getTransactionAbsCentavos(tx);
  if (isIncome(tx.type) && tx.cardId) return -getTransactionAbsCentavos(tx);
  return 0;
}

/** Mesma régua do resto do app: 80% acende o aviso, 100% estourou (projeção conta). */
export function budgetLevel(spentCents: number, projectedCents: number, targetCents: number): BudgetLevel {
  if (targetCents <= 0) return spentCents > 0 ? 'estourou' : 'ok';
  const top = Math.max(spentCents, projectedCents) / targetCents;
  if (top >= 1) return 'estourou';
  if (top >= 0.8) return 'atencao';
  return 'ok';
}

/**
 * Orçamentos do mês com a parte do cartão, e sugestões para as categorias
 * em que o cartão mais gastou nos últimos meses e ainda sem orçamento.
 */
export function cardBudget(
  transactions: readonly Transaction[],
  budgets: readonly BudgetInput[],
  cardId: string,
  todayISO: string,
  options: { lookbackMonths?: number; maxSuggestions?: number } = {},
): CardBudgetSummary {
  const month = todayISO.slice(0, 7);
  const lookback = options.lookbackMonths ?? 3;
  const maxSuggestions = options.maxSuggestions ?? 4;
  const past = new Set(Array.from({ length: lookback }, (_, i) => shiftMonth(month, -(i + 1))));

  // categoria -> { mês -> total, mês -> cartão }
  const spent = new Map<string, { label: string; total: Map<string, number>; card: Map<string, number> }>();
  for (const tx of transactions) {
    const v = signedSpend(tx);
    if (v === 0) continue;
    const ym = String(tx.date ?? '').slice(0, 7);
    if (ym !== month && !past.has(ym)) continue;
    const label = (tx.category ?? 'Diversos').trim() || 'Diversos';
    const key = norm(label);
    const row = spent.get(key) ?? { label, total: new Map(), card: new Map() };
    row.total.set(ym, (row.total.get(ym) ?? 0) + v);
    if (tx.cardId === cardId) row.card.set(ym, (row.card.get(ym) ?? 0) + v);
    spent.set(key, row);
  }

  const today = Number(todayISO.slice(8, 10));
  const lines: CardBudgetLine[] = budgets
    .filter(b => b.month === month)
    .map(b => {
      const row = spent.get(norm(b.category));
      const spentCents = Math.max(0, row?.total.get(month) ?? 0);
      const cardCents = Math.max(0, row?.card.get(month) ?? 0);
      const projectedCents = today > 0 ? Math.round((spentCents / today) * daysInMonth(month)) : spentCents;
      const targetCents = b.limitCents ?? b.targetAmountCents;
      return {
        category: b.category,
        targetCents,
        spentCents,
        cardCents,
        projectedCents,
        usedPct: targetCents > 0 ? Math.round((spentCents / targetCents) * 100) : 0,
        level: budgetLevel(spentCents, projectedCents, targetCents),
      };
    })
    .sort((a, b) => {
      const rank: Record<BudgetLevel, number> = { estourou: 0, atencao: 1, ok: 2 };
      return rank[a.level] - rank[b.level] || b.usedPct - a.usedPct || a.category.localeCompare(b.category, 'pt-BR');
    });

  const budgeted = new Set(lines.map(l => norm(l.category)));
  const suggestions: CardBudgetSuggestion[] = [];
  for (const [key, row] of spent) {
    if (budgeted.has(key)) continue;
    const months = [...past].filter(m => (row.total.get(m) ?? 0) > 0);
    const cardTotal = [...past].reduce((s, m) => s + Math.max(0, row.card.get(m) ?? 0), 0);
    if (months.length === 0 || cardTotal <= 0) continue;
    const total = months.reduce((s, m) => s + (row.total.get(m) ?? 0), 0);
    const averageCents = Math.round(total / months.length);
    if (averageCents < 1000) continue;
    suggestions.push({
      category: row.label,
      averageCents,
      cardAverageCents: Math.round(cardTotal / months.length),
      suggestedCents: Math.ceil((averageCents * 1.1) / 1000) * 1000,
      months: months.length,
    });
  }
  suggestions.sort((a, b) => b.cardAverageCents - a.cardAverageCents || a.category.localeCompare(b.category, 'pt-BR'));

  return { month, lines, suggestions: suggestions.slice(0, maxSuggestions) };
}
