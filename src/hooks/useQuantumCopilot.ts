import { useMemo } from 'react';
import type { Transaction, RecurringTask } from '../shared/types/transaction';
import { formatBRL, toCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';
import { getTransactionCentavos, isInvoicePayment } from '../utils/transactionUtils';
import type { TimeRange } from './useFinancialData';
import { parseTxDate, todayLocalISO } from '../shared/lib/txDate';
import { recurringCents } from '../lib/recurringSummary';

export type InsightSeverity = 'critical' | 'warning' | 'info' | 'positive';

export interface CopilotInsight {
  id:       string;
  severity: InsightSeverity;
  emoji:    string;
  title:    string;
  body:     string;
  metric?:  string;
}

interface Params {
  uid:            string;
  transactions:   Transaction[];
  recurringTasks: RecurringTask[];
  balance:        number | null;
  timeRange:      TimeRange;
  historyReady:   boolean;
  recurringReady: boolean;
  /** Financial health score 0–100 from useFinancialMetrics (optional). */
  healthScore?:   number;
}

function txCents(tx: Transaction): number {
  return Math.abs(getTransactionCentavos(tx) ?? 0);
}

function isExpense(tx: Transaction): boolean {
  return (tx.type === 'saida' || tx.type === 'despesa') && !isInvoicePayment(tx);
}
function isIncome(tx: Transaction): boolean {
  return tx.type === 'entrada' || tx.type === 'receita';
}

function groupByCat(txs: Transaction[]): Record<string, number> {
  const map: Record<string, number> = {};
  for (const tx of txs) {
    if (!isExpense(tx)) continue;
    const c = tx.category ?? 'Outros';
    map[c] = (map[c] ?? 0) + txCents(tx);
  }
  return map;
}

function closedWeekBoundaries(now: Date) {
  const monday = now.getDate() - (now.getDay() + 6) % 7;
  const atDay = (offset: number) => new Date(now.getFullYear(), now.getMonth(), monday + offset);
  return { olderStart: atDay(-14), latestStart: atDay(-7), currentStart: atDay(0) };
}

function weekRangeLabel(start: Date) {
  const end = new Date(start.getFullYear(), start.getMonth(), start.getDate() + 6);
  const label = (date: Date) => todayLocalISO(date).split('-').reverse().join('/');
  return `${label(start)} a ${label(end)}`;
}

export function computeCopilotInsights(
  transactions: Transaction[],
  recurringTasks: RecurringTask[],
  balance: number | null,
  healthScore?: number,
): CopilotInsight[] {
  const insights: CopilotInsight[] = [];
  const now = new Date();
  const curMonth = now.getMonth();
  const curYear  = now.getFullYear();
  const dayOfMonth = now.getDate();
  const daysInMonth = new Date(curYear, curMonth + 1, 0).getDate();

  const monthStart = new Date(curYear, curMonth, 1);
  // tx.date is a civil date: include all of today in the device's timezone.
  const tomorrowStart = new Date(curYear, curMonth, dayOfMonth + 1);
  const thisMonthTxs = transactions.filter(tx => {
    const date = parseTxDate(tx.date);
    return date >= monthStart && date < tomorrowStart;
  });

  // ── 1. Burn-rate / reserva ──────────────────────────────────────────────────
  const totalExpenseCents = thisMonthTxs.filter(isExpense).reduce((s, tx) => s + txCents(tx), 0);
  if (totalExpenseCents > 0 && dayOfMonth > 3) {
    const dailyBurnCents = totalExpenseCents / dayOfMonth;
    const cashCents      = balance === null ? 0 : toCentavos(balance);
    const daysLeft       = cashCents > 0 ? Math.floor(cashCents / dailyBurnCents) : 0;
    const projectedEnd   = totalExpenseCents / dayOfMonth * daysInMonth;

    if (daysLeft > 0 && daysLeft <= 60) {
      insights.push({
        id:       'burn-rate',
        severity: daysLeft <= 15 ? 'critical' : daysLeft <= 30 ? 'warning' : 'info',
        emoji:    '🔥',
        title:    'Ritmo de uso do caixa',
        body:     `Ao ritmo observado de ${formatBRL(Math.round(dailyBurnCents) as Centavos)}/dia, o saldo atual cobriria cerca de ${daysLeft} dias sem novas entradas.`,
        metric:   `${daysLeft}d restantes`,
      });
    } else if (projectedEnd > 0) {
      const incomeCents = thisMonthTxs.filter(isIncome).reduce((s, tx) => s + txCents(tx), 0);
      if (incomeCents > 0) {
        const pct = Math.round((projectedEnd / incomeCents) * 100);
        if (pct > 90) {
          insights.push({
            id:       'burn-rate',
            severity: pct >= 100 ? 'critical' : 'warning',
            emoji:    '🔥',
            title:    'Projeção de Gastos',
            body:     `Projeção: ${formatBRL(Math.round(projectedEnd) as Centavos)} até fim do mês — ${pct}% da receita.`,
            metric:   `${pct}% da receita`,
          });
        }
      }
    }
  }

  // ── 2. Spike de categoria (vs. média dos 3 meses anteriores) ───────────────
  const prevMonthsTxs = transactions.filter(tx => {
    const d = parseTxDate(tx.date ?? '');
    const age = (curYear - d.getFullYear()) * 12 + (curMonth - d.getMonth());
    return age >= 1 && age <= 3;
  });

  if (prevMonthsTxs.length >= 5) {
    const prevByCat   = groupByCat(prevMonthsTxs);
    const thisByCat   = groupByCat(thisMonthTxs);
    const adjustedDay = Math.max(dayOfMonth, 1);

    let topCat   = '';
    let topDelta = 0;

    for (const [cat, thisCents] of Object.entries(thisByCat)) {
      const prev = prevByCat[cat] ?? 0;
      if (prev < 100) continue; // ignore insignificant categories
      const months = 3;
      const avgMonthly = prev / months;
      const thisProjected = (thisCents / adjustedDay) * daysInMonth;
      const delta = avgMonthly > 0 ? ((thisProjected - avgMonthly) / avgMonthly) * 100 : 0;

      if (delta > topDelta) {
        topDelta = delta;
        topCat   = cat;
      }
    }

    if (topCat && topDelta >= 20) {
      insights.push({
        id:       `spike-${topCat}`,
        severity: topDelta >= 60 ? 'warning' : 'info',
        emoji:    '📈',
        title:    `Pico em ${topCat}`,
        body:     `Projeção de gasto em ${topCat} este mês está ${Math.round(topDelta)}% acima da sua média.`,
        metric:   `+${Math.round(topDelta)}% vs média`,
      });
    }
  }

  // ── 3. Assinaturas ativas ───────────────────────────────────────────────────
  const subscriptions = recurringTasks.filter(task =>
    task.active !== false &&
    typeof task.category === 'string' &&
    task.category.trim().toLowerCase() === 'assinaturas' &&
    (task.type === undefined || task.type === 'saida' || task.type === 'despesa'),
  );
  if (subscriptions.length >= 2) {
    const monthly = subscriptions.filter(task => task.frequency !== 'anual');
    const annual = subscriptions.filter(task => task.frequency === 'anual');
    const price = (tasks: RecurringTask[]) =>
      formatBRL(tasks.reduce((sum, task) => sum + recurringCents(task), 0) as Centavos);
    const amounts = [
      monthly.length > 0 ? `${price(monthly)} por mês` : '',
      annual.length > 0 ? `${price(annual)} por ano` : '',
    ].filter(Boolean).join(' e ');
    insights.push({
      id:       'subscriptions',
      severity: subscriptions.length >= 5 ? 'warning' : 'info',
      emoji:    '📦',
      title:    `${subscriptions.length} Assinaturas Ativas`,
      body:     `Valores cadastrados: ${amounts}.`,
    });
  }

  // ── 4. Duas semanas encerradas (segunda a domingo) ─────────────────────────
  const { olderStart, latestStart, currentStart } = closedWeekBoundaries(now);
  let latestWeekCents = 0;
  let olderWeekCents = 0;
  for (const tx of transactions) {
    if (!isExpense(tx)) continue;
    const date = parseTxDate(tx.date);
    if (date >= latestStart && date < currentStart) latestWeekCents += txCents(tx);
    else if (date >= olderStart && date < latestStart) olderWeekCents += txCents(tx);
  }

  if (olderWeekCents > 0 && latestWeekCents > 0) {
    const weekDelta = ((latestWeekCents - olderWeekCents) / olderWeekCents) * 100;
    if (Math.abs(weekDelta) >= 20) {
      const isUp = weekDelta > 0;
      const percent = Math.round(Math.abs(weekDelta));
      insights.push({
        id:       'week-delta',
        severity: isUp && weekDelta >= 40 ? 'warning' : isUp ? 'info' : 'positive',
        emoji:    isUp ? '📊' : '✅',
        title:    isUp ? 'Gastos aumentaram na última semana fechada' : 'Gastos caíram na última semana fechada',
        body:     `De ${weekRangeLabel(latestStart)}, você registrou ${formatBRL(latestWeekCents as Centavos)} em gastos, ${percent}% a ${isUp ? 'mais' : 'menos'} que de ${weekRangeLabel(olderStart)} (${formatBRL(olderWeekCents as Centavos)}).`,
        metric:   `${isUp ? '+' : '-'}${percent}%`,
      });
    }
  }

  // ── 5. Taxa de poupança ─────────────────────────────────────────────────────
  const totalIncomeCents = thisMonthTxs.filter(isIncome).reduce((s, tx) => s + txCents(tx), 0);
  if (totalIncomeCents > 0 && totalExpenseCents > 0 && dayOfMonth >= 10) {
    const savedCents   = totalIncomeCents - totalExpenseCents;
    const savingsRate  = (savedCents / totalIncomeCents) * 100;
    if (savingsRate >= 20) {
      insights.push({
        id:       'savings-rate',
        severity: 'positive',
        emoji:    '🏆',
        title:    'Taxa de Poupança Excelente',
        body:     `Você está poupando ${savingsRate.toFixed(0)}% da sua renda este mês — acima da meta recomendada de 20%.`,
        metric:   `${savingsRate.toFixed(0)}% poupado`,
      });
    } else if (savingsRate < 0) {
      insights.push({
        id:       'savings-rate',
        severity: 'critical',
        emoji:    '🚨',
        title:    'Despesas Superam Receitas',
        body:     `Seus gastos já superam a renda em ${formatBRL(Math.abs(savedCents) as Centavos)} este mês.`,
        metric:   `−${formatBRL(Math.abs(savedCents) as Centavos)}`,
      });
    }
  }

  // ── 6. Financial health score ───────────────────────────────────────────────
  if (typeof healthScore === 'number' && Number.isFinite(healthScore)) {
    const score = Math.round(Math.max(0, Math.min(100, healthScore)));
    let severity: InsightSeverity;
    let emoji: string;
    let title: string;
    let body: string;

    if (score >= 80) {
      severity = 'positive';
      emoji    = '🏅';
      title    = `Saúde Financeira: ${score}/100`;
      body     = `Sua pontuação de saúde financeira está excelente. Continue mantendo bons hábitos de poupança e controle de dívidas.`;
    } else if (score >= 60) {
      severity = 'info';
      emoji    = '💡';
      title    = `Saúde Financeira: ${score}/100`;
      body     = `Sua saúde financeira está boa, mas há espaço para melhorar. Avalie reduzir o comprometimento de renda em despesas fixas.`;
    } else if (score >= 40) {
      severity = 'warning';
      emoji    = '⚠️';
      title    = `Saúde Financeira: ${score}/100`;
      body     = `Atenção: sua pontuação financeira indica vulnerabilidade. Foque em reduzir passivos e aumentar a reserva de emergência.`;
    } else {
      severity = 'critical';
      emoji    = '🚨';
      title    = `Saúde Financeira Crítica: ${score}/100`;
      body     = `Situação financeira requer ação imediata. Reduza gastos discricionários e priorize quitar as dívidas de maior custo.`;
    }

    insights.push({ id: 'health-score', severity, emoji, title, body, metric: `${score}/100` });
  }

  // Limit to 5 most relevant, prioritizing critical/warning
  const priority: Record<InsightSeverity, number> = { critical: 0, warning: 1, info: 2, positive: 3 };
  return insights
    .sort((a, b) => priority[a.severity] - priority[b.severity])
    .slice(0, 5);
}

export function useQuantumCopilot({
  uid,
  transactions,
  recurringTasks,
  balance,
  timeRange,
  historyReady,
  recurringReady,
  healthScore,
}: Params): { insights: CopilotInsight[]; hasInsights: boolean } {
  const insights = useMemo(() => {
    if (!uid) return [];
    return computeCopilotInsights(
      historyReady ? transactions : [],
      recurringReady ? recurringTasks : [],
      historyReady ? balance : null,
      historyReady ? healthScore : undefined,
    );
  }, [uid, historyReady, recurringReady, transactions, recurringTasks, balance, timeRange, healthScore]); // timeRange triggers refresh

  return { insights, hasInsights: insights.length > 0 };
}
