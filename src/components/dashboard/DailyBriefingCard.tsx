import { useMemo, type ComponentType, type JSX } from 'react';
import { TrendingUp, TrendingDown, PiggyBank, CalendarDays, Sparkles, ChevronRight } from 'lucide-react';

import {
  computeAnomalies,
  computeForecast,
  computeKPIs,
  type InsightContext,
} from '../../lib/insightsEngine';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { priority } from '../../features/intelligence/decisions';
import type { Transaction, Account, RecurringTask } from '../../shared/types/transaction';
import type { ActionProposal } from '../../shared/schemas/agentSchemas';
import type { ActionSummaryRow } from '../../features/ai-agent/ActionConfirmationSheet';
import type { Budget } from '../../hooks/useBudgets';
import { formatPercent, roundForDisplay } from '../../utils/formatters';

export interface BudgetProposalPresentation {
  title: string;
  question: string;
  rows: ActionSummaryRow[];
}

interface Props {
  tasks?: RecurringTask[];
  transactions: Transaction[];
  accounts: Account[];
  cardOpenInvoicesCents: Centavos;
  currentMonth: string; // YYYY-MM format
  budgets: Budget[];
  forecastStatus: 'loading' | 'unavailable' | 'ready';
  /** Receitas recorrentes ainda por cair no mês (entram na previsão do saldo). */
  pendingRecurringIncomeCents?: Centavos | undefined;
  /** Optional navigation callback — if provided, each item shows a CTA link. */
  onNavigate?: (page: string) => void;
  /** Optional — when set, anomaly items show a "Criar orçamento" CTA. */
  onPropose?: (proposal: ActionProposal, pres: BudgetProposalPresentation) => void;
}

type BriefingSeverity = 'ok' | 'warn' | 'critical';

interface BriefingItem {
  id: string;
  Icon: ComponentType<{ className?: string }>;
  title: string;
  value: string;
  severity: BriefingSeverity;
  navTarget: string;
  /** Present only for anomaly items when a create_budget proposal can be generated. */
  budgetProposal?: { proposal: ActionProposal; pres: BudgetProposalPresentation };
}

const SEV: Record<BriefingSeverity, { border: string; icon: string; badge: string; label: string }> = {
  ok:       { border: 'border-l-emerald-500', icon: 'text-emerald-400', badge: 'bg-emerald-500/10 text-emerald-400 border-emerald-500/25', label: 'OK' },
  warn:     { border: 'border-l-amber-500',   icon: 'text-amber-400',   badge: 'bg-amber-500/10 text-amber-400 border-amber-500/25',   label: 'Atenção' },
  critical: { border: 'border-l-red-500',     icon: 'text-red-400',     badge: 'bg-red-500/10 text-red-400 border-red-500/25',         label: 'Alerta' },
};

function localDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export function DailyBriefingCard({
  tasks,
  transactions,
  accounts,
  cardOpenInvoicesCents,
  currentMonth,
  budgets,
  forecastStatus,
  pendingRecurringIncomeCents,
  onNavigate,
  onPropose,
}: Props): JSX.Element | null {
  const { items, forecast, forecastNotice } = useMemo(() => {
    const today = localDateKey(); // YYYY-MM-DD local
    const ctx: InsightContext = {
      transactions, accounts, today, currentMonth, cardOpenInvoicesCents, pendingRecurringIncomeCents,
    };

    const anomalies = computeAnomalies(ctx);
    const kpis = computeKPIs(ctx);
    const hasMonthlyActivity = kpis.monthlyIncomeCents > 0 || kpis.monthlyExpenseCents > 0;
    const fc = hasMonthlyActivity && forecastStatus === 'ready' ? computeForecast(ctx) : null;
    const forecastNotice = !hasMonthlyActivity || forecastStatus === 'ready' ? null
      : forecastStatus === 'loading' ? 'Carregando receitas recorrentes para estimar o resultado do mês.'
        : 'Receitas recorrentes não confirmadas. O resultado previsto do mês está pausado.';

    const built: BriefingItem[] = [];

    // A. Top anomaly — gera create_budget proposal quando gasto está acima da média
    const topAnomaly = anomalies.find(a => a.deltaPct > 0);
    if (topAnomaly && topAnomaly.severity !== 'low') {
      const hasCurrentBudget = budgets.some(
        b => b.month === currentMonth && b.category.trim().toLowerCase() === topAnomaly.category.trim().toLowerCase(),
      );
      // avgCents é média de valores inteiros (value_cents); Math.round garante int sem
      // infringir a proibição de Math.round(reais*100) — aqui já estamos em centavos.
      const limitCents = Math.round(topAnomaly.avgCents) as Centavos;
      const budgetProposal: BriefingItem['budgetProposal'] = limitCents > 0 && !hasCurrentBudget
        ? {
            proposal: {
              kind: 'create_budget',
              status: 'pending',
              payload: { category: topAnomaly.category, limitCents, competencia: currentMonth },
            },
            pres: {
              title: 'Criar orçamento',
              question: `Definir limite de ${formatBRL(limitCents)} para "${topAnomaly.category}" em ${currentMonth}?`,
              rows: [
                { label: 'Categoria', value: topAnomaly.category },
                { label: 'Limite sugerido', value: formatBRL(limitCents), emphasis: true },
                { label: 'Competência', value: currentMonth },
                { label: 'Gasto atual', value: formatBRL(Math.abs(topAnomaly.currentCents) as Centavos) },
              ],
            },
          }
        : undefined;

      const anomalyItem: BriefingItem = {
        id: 'anomaly-0',
        Icon: topAnomaly.deltaPct > 0 ? TrendingUp : TrendingDown,
        title: `${topAnomaly.category} ${topAnomaly.deltaPct > 0 ? '+' : ''}${topAnomaly.deltaPct}% vs. média`,
        value: formatBRL(Math.abs(topAnomaly.currentCents) as Centavos),
        severity: topAnomaly.severity === 'high' ? 'critical' : 'warn',
        navTarget: 'history',
      };
      if (budgetProposal) anomalyItem.budgetProposal = budgetProposal;
      built.push(anomalyItem);
    }

    // B. Savings rate
    if (kpis.monthlyIncomeCents > 0) {
      // Severidade pelo mesmo valor arredondado que o texto exibe (19,96 → "20,0%" = ok).
      const savingsShown = roundForDisplay(kpis.savingsRatePct, 1);
      // Gasto acima da receita: o percentual negativo ficava absurdo com pouca
      // receita (−90.525,0%). Mostra quanto passou, em reais.
      const deficitCents = kpis.monthlyExpenseCents - kpis.monthlyIncomeCents;
      built.push(savingsShown < 0 && deficitCents > 0
        ? {
            id: 'savings',
            Icon: PiggyBank,
            title: 'Gasto acima da receita do mês',
            value: formatBRL(deficitCents as Centavos),
            severity: 'critical',
            navTarget: 'planning',
          }
        : {
            id: 'savings',
            Icon: PiggyBank,
            title: 'Taxa de poupança do mês',
            value: formatPercent(savingsShown, 1),
            severity: savingsShown >= 20 ? 'ok' : savingsShown >= 5 ? 'warn' : 'critical',
            navTarget: 'planning',
          });
    }

    // C. Forecast
    if (fc && fc.daysRemaining > 0) {
      built.push({
        id: 'forecast',
        Icon: CalendarDays,
        title: `Resultado previsto do mês (${fc.daysRemaining} dias restantes)`,
        value: formatBRL(Math.abs(fc.projectedBalanceCents) as Centavos),
        severity:
          fc.projectedBalanceCents < 0
            ? 'critical'
            : fc.projectedBalanceCents < kpis.monthlyIncomeCents * 0.1
              ? 'warn'
              : 'ok',
        navTarget: 'simulation',
      });
    }

    // Uma revisão pode substituir um indicador verde, nunca um alerta.
    const review = tasks && priority(tasks, transactions, today);
    if (review) {
      const item: BriefingItem = { id:'review', Icon: CalendarDays, title:review.title, value:review.detail,
        severity:'warn', navTarget:review.destination };
      const green = built.findIndex(i => i.severity === 'ok');
      if (green >= 0) built.splice(green,built.length >= 3 ? 1 : 0,item);
      else if (built.length < 3) built.push(item);
    }
    return { items: built.slice(0, 3), forecast: fc, forecastNotice };
  }, [tasks, transactions, accounts, cardOpenInvoicesCents, currentMonth, budgets, forecastStatus, pendingRecurringIncomeCents]);

  if (items.length === 0 && !forecastNotice) return null;

  return (
    <div className="rounded-xl border border-quantum-border bg-quantum-card p-4 space-y-3">
      {/* Header */}
      <div className="flex items-center gap-2">
        <Sparkles className="h-4 w-4 text-quantum-accent" />
        <p className="text-xs font-semibold text-quantum-fgMuted">Briefing de Hoje</p>
      </div>
      {forecastNotice && <p role="status" className="text-xs text-quantum-fgMuted">{forecastNotice}</p>}
      {/* Items */}
      {items.map(item => {
        const sev = SEV[item.severity];
        return (
          <div key={item.id} className={`flex items-center gap-3 border-l-2 pl-3 ${sev.border}`}>
            <item.Icon className={`h-4 w-4 shrink-0 ${sev.icon}`} />
            <div className="flex-1 min-w-0">
              <p className="text-xs text-quantum-fgMuted truncate">{item.title}</p>
              <p className="text-sm font-semibold text-quantum-fg">
                {item.id === 'forecast' && forecast && forecast.projectedBalanceCents < 0 && <span className="mr-0.5">−</span>}
                {item.value}
              </p>
              <div className="flex items-center gap-3 mt-0.5">
                {onNavigate && (
                  <button
                    onClick={() => onNavigate(item.navTarget)}
                    className={`text-xs font-semibold ${sev.icon} opacity-70 hover:opacity-100 transition-opacity`}
                  >
                    Ver →
                  </button>
                )}
                {onPropose && item.budgetProposal && (
                  <button
                    onClick={() => onPropose(item.budgetProposal!.proposal, item.budgetProposal!.pres)}
                    className="text-xs font-semibold text-quantum-accent opacity-80 hover:opacity-100 transition-opacity flex items-center gap-0.5"
                  >
                    Criar orçamento <ChevronRight className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            </div>
            <span className={`text-xs font-semibold px-1.5 py-0.5 rounded-full border shrink-0 ${sev.badge}`}>
              {sev.label}
            </span>
          </div>
        );
      })}
    </div>
  );
}
