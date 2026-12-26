// Plano do mês: limites por categoria montados a partir das médias e uma conta
// só (renda de um mês típico − limites = sobra), no estilo do orçamento
// flexível do Monarch e do "planejado × gasto" do Mobills. Tudo em centavos
// inteiros e puro: a tela só lê o resultado e grava quando a pessoa toca.
import type { Transaction } from '../../../shared/types/transaction';
import { budgetFlowDirection, isCardRefund } from '../../../utils/transactionUtils';

/** Meses fechados usados para as médias. */
export const PLAN_LOOKBACK_MONTHS = 3;
/** Abaixo disso (média por mês) a categoria não entra na sugestão. */
const MIN_SUGGESTION_CENTS = 1_000;
/** Limites sugeridos sobem para o múltiplo de R$ 10 seguinte. */
const ROUND_TO_CENTS = 1_000;

export interface PlanBudget {
  id: string;
  category: string;
  month: string;
  targetAmountCents: number;
  /** Ligado: recebe a sobra do mês anterior. */
  carryOver?: boolean;
  /** Sobra do mês anterior, ligada ou não. */
  availableCents?: number;
  /** Parte da sobra já somada ao limite. */
  carriedCents?: number;
}

export interface PlanSuggestion {
  category: string;
  /** Média por mês na janela inteira (meses sem gasto contam como zero). */
  avgCents: number;
  /** Limite sugerido: a média arredondada para cima em R$ 10. */
  suggestedCents: number;
  /** Em quantos dos meses da janela houve gasto. */
  monthsWithSpend: number;
  /** "todo mês" quando apareceu em todos os meses; "às vezes" nos demais. */
  frequency: 'monthly' | 'sometimes';
}

export interface PlanLine {
  category: string;
  /** Limite do mês, já com a sobra somada. */
  targetCents: number;
  spentCents: number;
  /** Limite − gasto (negativo quando passou). */
  leftCents: number;
}

export interface OutsideLine {
  category: string;
  spentCents: number;
  /** Limite sugerido para incluir no plano (média ou, sem média, o gasto). */
  suggestedCents: number;
}

export interface MonthPlan {
  month: string;
  /** Meses usados para as médias, do mais antigo ao mais novo. */
  lookback: string[];
  /** Renda de um mês típico: mediana da renda dos meses da janela. */
  typicalIncomeCents: number;
  /** Sugestões para as categorias ainda sem limite no mês. */
  suggestions: PlanSuggestion[];
  /** Limites do mês, com o gasto de cada um. */
  lines: PlanLine[];
  /** Soma dos limites, sem a sobra (que não sai da renda deste mês). */
  plannedCents: number;
  /** Sobra do mês anterior já somada aos limites. */
  carriedCents: number;
  /** Limites com sobra do mês anterior ainda não somada. */
  carryOffers: Array<{ id: string; category: string; cents: number }>;
  spentInPlanCents: number;
  /** Quanto ainda cabe nos limites (nunca conta o que passou de um para outro). */
  leftCents: number;
  /** Gasto do mês em categorias sem limite. */
  outside: OutsideLine[];
  outsideCents: number;
  /** Limites do mês anterior, para repetir o plano com um toque. */
  previousBudgets: PlanBudget[];
  /** Data (AAAA-MM-DD) do lançamento mais recente, para dizer até quando o gasto vai. */
  lastEntryDate: string | null;
}

export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y ?? 2000, (m ?? 1) - 1 + delta, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function centsOf(tx: Transaction): number {
  const v = tx.value_cents;
  return typeof v === 'number' && Number.isSafeInteger(v) ? Math.abs(v) * (isCardRefund(tx) ? -1 : 1) : 0;
}

function isLive(tx: Transaction): boolean {
  return tx.isDeleted !== true && (tx.deletedAt === undefined || tx.deletedAt === null);
}

function normCat(cat: string | undefined): string {
  return (cat ?? '').trim().toLowerCase();
}

function roundUp(cents: number): number {
  return Math.ceil(cents / ROUND_TO_CENTS) * ROUND_TO_CENTS;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1
    ? sorted[mid] ?? 0
    : Math.round(((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2);
}

/**
 * Monta o plano do `month` (AAAA-MM). As médias usam os meses fechados antes
 * dele. Gasto = saída de consumo (sem pagamento de fatura com compras
 * lançadas, sem aplicação/resgate, sem transferência), igual ao orçamento.
 */
export function buildMonthPlan(
  transactions: readonly Transaction[],
  budgets: readonly PlanBudget[],
  month: string,
): MonthPlan {
  const lookback = Array.from({ length: PLAN_LOOKBACK_MONTHS }, (_, i) => shiftMonth(month, i - PLAN_LOOKBACK_MONTHS));
  const lookbackSet = new Set(lookback);

  const incomeByMonth = new Map<string, number>(lookback.map(m => [m, 0]));
  // categoria normalizada → nome exibido + gasto por mês da janela
  const spendHistory = new Map<string, { name: string; byMonth: Map<string, number> }>();
  const spendThisMonth = new Map<string, { name: string; cents: number }>();
  let lastEntryDate: string | null = null;

  for (const tx of transactions) {
    if (!isLive(tx)) continue;
    const date = (tx.date ?? '').slice(0, 10);
    if (date.length < 7) continue;
    if (!lastEntryDate || date > lastEntryDate) lastEntryDate = date;
    const txMonth = date.slice(0, 7);
    const direction = budgetFlowDirection(tx);
    if (direction === null) continue;
    const cents = centsOf(tx);
    if (cents === 0) continue;

    if (direction === 'income') {
      if (lookbackSet.has(txMonth)) incomeByMonth.set(txMonth, (incomeByMonth.get(txMonth) ?? 0) + cents);
      continue;
    }

    const name = (tx.category ?? '').trim() || 'Outros';
    const key = normCat(name);
    if (lookbackSet.has(txMonth)) {
      const entry = spendHistory.get(key) ?? { name, byMonth: new Map<string, number>() };
      entry.byMonth.set(txMonth, (entry.byMonth.get(txMonth) ?? 0) + cents);
      spendHistory.set(key, entry);
    } else if (txMonth === month) {
      const entry = spendThisMonth.get(key) ?? { name, cents: 0 };
      entry.cents += cents;
      spendThisMonth.set(key, entry);
    }
  }

  const avgOf = (key: string): number => {
    const entry = spendHistory.get(key);
    if (!entry) return 0;
    let total = 0;
    for (const v of entry.byMonth.values()) total += v;
    return Math.round(total / PLAN_LOOKBACK_MONTHS);
  };

  const monthBudgets = budgets.filter(b => b.month === month);
  const budgeted = new Set(monthBudgets.map(b => normCat(b.category)));

  const suggestions: PlanSuggestion[] = [];
  for (const [key, entry] of spendHistory) {
    if (budgeted.has(key)) continue;
    const avgCents = avgOf(key);
    if (avgCents < MIN_SUGGESTION_CENTS) continue;
    const monthsWithSpend = entry.byMonth.size;
    suggestions.push({
      category: entry.name,
      avgCents,
      suggestedCents: roundUp(avgCents),
      monthsWithSpend,
      frequency: monthsWithSpend >= PLAN_LOOKBACK_MONTHS ? 'monthly' : 'sometimes',
    });
  }
  suggestions.sort((a, b) => b.avgCents - a.avgCents || a.category.localeCompare(b.category, 'pt-BR'));

  const lines: PlanLine[] = monthBudgets
    .map(b => {
      const spentCents = spendThisMonth.get(normCat(b.category))?.cents ?? 0;
      const targetCents = b.targetAmountCents + (b.carriedCents ?? 0);
      return { category: b.category, targetCents, spentCents, leftCents: targetCents - spentCents };
    })
    .sort((a, b) => a.leftCents - b.leftCents || b.targetCents - a.targetCents);

  const plannedCents = monthBudgets.reduce((s, b) => s + b.targetAmountCents, 0);
  const carriedCents = monthBudgets.reduce((s, b) => s + (b.carriedCents ?? 0), 0);
  const carryOffers = monthBudgets
    .filter(b => b.carryOver !== true && (b.availableCents ?? 0) > 0)
    .map(b => ({ id: b.id, category: b.category, cents: b.availableCents ?? 0 }));
  const spentInPlanCents = lines.reduce((s, l) => s + l.spentCents, 0);
  const leftCents = lines.reduce((s, l) => s + Math.max(0, l.leftCents), 0);

  const outside: OutsideLine[] = [];
  for (const [key, entry] of spendThisMonth) {
    if (budgeted.has(key) || entry.cents <= 0) continue;
    const avg = avgOf(key);
    outside.push({
      category: entry.name,
      spentCents: entry.cents,
      suggestedCents: roundUp(Math.max(avg, entry.cents)),
    });
  }
  outside.sort((a, b) => b.spentCents - a.spentCents);
  const outsideCents = outside.reduce((s, o) => s + o.spentCents, 0);

  const previousMonth = shiftMonth(month, -1);
  const previousBudgets = budgets.filter(b => b.month === previousMonth);

  return {
    month,
    lookback,
    typicalIncomeCents: median([...incomeByMonth.values()]),
    suggestions,
    lines,
    plannedCents,
    carriedCents,
    carryOffers,
    spentInPlanCents,
    leftCents,
    outside,
    outsideCents,
    previousBudgets,
    lastEntryDate,
  };
}
