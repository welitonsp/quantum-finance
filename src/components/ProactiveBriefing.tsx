import { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BrainCircuit, ChevronDown, ChevronUp, RefreshCw,
  AlertTriangle, ShieldCheck, AlertCircle, Info, X, type LucideIcon,
} from 'lucide-react';
import { GeminiService } from '../features/ai-chat/GeminiService';
import type { DashboardKPIs, CategoryChartPoint, TimeRange } from '../hooks/useFinancialData';
import type { ForecastResult } from '../hooks/useForecast';
import type { BudgetInsight } from '../hooks/useBudgets';

export interface MonteCarloData {
  survivalRate:    number;
  ruinProbability: number;
  riskLevel:       'safe' | 'attention' | 'critical';
  insight:         string;
  mcLoading:       boolean;
  mcError?:        boolean;
}

// Safe numeric coercion — returns 0 for NaN, Infinity, null, undefined, non-numeric strings
const safe = (v: unknown): number => (Number.isFinite(Number(v)) ? Number(v) : 0);

// ─── Types ────────────────────────────────────────────────────────────────────

type Severity = 'critical' | 'warning' | 'ok' | 'unavailable';

interface SeverityConfig {
  icon:       LucideIcon;
  iconClass:  string;
  badgeClass: string;
  barClass:   string;
  label:      string;
}

const SEVERITY_CONFIG: Record<Severity, SeverityConfig> = {
  critical: {
    icon:       AlertTriangle,
    iconClass:  'text-red-400',
    badgeClass: 'bg-red-500/10 border-red-500/30 text-red-400',
    barClass:   'bg-red-600',
    label:      'Alerta Crítico',
  },
  warning: {
    icon:       AlertCircle,
    iconClass:  'text-amber-400',
    badgeClass: 'bg-amber-500/10 border-amber-500/30 text-amber-400',
    barClass:   'bg-amber-500',
    label:      'Atenção Necessária',
  },
  unavailable: {
    icon:       Info,
    iconClass:  'text-quantum-fgMuted',
    badgeClass: 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted',
    barClass:   'bg-quantum-border',
    label:      'Projeção indisponível',
  },
  ok: {
    icon:       ShieldCheck,
    iconClass:  'text-emerald-400',
    badgeClass: 'bg-emerald-500/10 border-emerald-500/30 text-emerald-400',
    barClass:   'bg-emerald-500',
    label:      'Finanças Estáveis',
  },
};

function calcSeverity(forecast: ForecastResult | undefined, riskLevel?: MonteCarloData['riskLevel']): Severity {
  if (forecast?.minBalance !== undefined && forecast.minBalance < 0) return 'critical';
  if (forecast?.health === 'warning') return 'warning';
  if (riskLevel === 'critical') return 'critical';
  if (riskLevel === 'attention') return 'warning';
  return forecast || riskLevel === 'safe' ? 'ok' : 'unavailable';
}

// ─── Props ────────────────────────────────────────────────────────────────────

interface Props {
  uid:             string;
  kpis:            DashboardKPIs;
  categoryData:    CategoryChartPoint[];
  timeRange:       TimeRange;
  dataLoading:     boolean;
  forecast?:       ForecastResult;
  budgets?:        BudgetInsight[];
  monteCarloData?: MonteCarloData;
  className?:      string;
}

// ─── Component ────────────────────────────────────────────────────────────────

export default function ProactiveBriefing({
  uid, kpis, categoryData, timeRange, dataLoading, forecast, budgets, monteCarloData, className = '',
}: Props) {
  const [briefing,  setBriefing]  = useState<string | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [expanded,  setExpanded]  = useState(true);
  const [dismissed, setDismissed] = useState(false);
  const [errored,   setErrored]   = useState(false);

  // Anti-spam: only call AI when data key actually changes
  const lastCallKey = useRef<string>('');
  const requestVersion = useRef(0);

  // Budget hash: only non-success items sorted deterministically by category name.
  // Changes only when a budget crosses a status threshold — keeps anti-spam intact.
  const budgetHash = (budgets ?? [])
    .filter(b => b.status !== 'success')
    .sort((a, b) => a.category.localeCompare(b.category))
    .map(b => `${b.category}:${b.status}`)
    .join('|');

  // Stable key: selected range, totals, forecast health and budget alert states
  const dataKey = `${timeRange}|${Math.round(kpis.totalBalance)}|${Math.round(kpis.totalIncome)}|${Math.round(kpis.totalExpense)}|${Math.round(forecast?.minBalance ?? 0)}|${forecast?.health ?? ''}|${budgetHash}`;

  const hasData = kpis.totalIncome > 0 || kpis.totalExpense > 0;

  const fetchBriefing = useCallback(async (forced = false) => {
    if (!uid || dataLoading || !hasData) return;

    const version = ++requestVersion.current;
    setAiLoading(true);
    setErrored(false);
    if (forced) {
      setBriefing(null);
      setExpanded(true);
    }

    try {
      const forecastPayload = forecast
        ? { projectedBalance: forecast.finalBalance, minBalance: forecast.minBalance, health: forecast.health }
        : undefined;

      // ── Budget context: dedup → filter → sort → top-3 → clamp 500 chars ──
      const rawBudgets = budgets ?? [];
      const dedupedBudgets = Array.from(
        new Map(rawBudgets.map(b => [b.category, b])).values(),
      );
      const alertingBudgets = dedupedBudgets
        .filter(b => b.status !== 'success')
        .sort((a, b) => (a.status === 'danger' ? -1 : b.status === 'danger' ? 1 : 0))
        .slice(0, 3);

      const rawBudgetContext = alertingBudgets
        .map(b =>
          `${b.category.trim()}: ${b.status.toUpperCase()}, ` +
          `gasto ${safe(b.spent).toFixed(2)} de ${safe(b.targetAmount).toFixed(2)}, ` +
          `proj. ${safe(b.projectedSpend).toFixed(2)}`,
        )
        .join('\n')
        .slice(0, 500); // absolute token guard

      const budgetContext = rawBudgetContext.trim() || undefined; // undefined → omit block from prompt

      const text = await GeminiService.generateProactiveBriefing(
        kpis, categoryData, timeRange, forecastPayload, budgetContext,
      );
      if (version !== requestVersion.current) return;
      setBriefing(text);
      setExpanded(true);
      setDismissed(false);
    } catch {
      if (version !== requestVersion.current) return;
      setErrored(true);
      setBriefing(null);
    } finally {
      if (version === requestVersion.current) setAiLoading(false);
    }
  }, [uid, dataLoading, hasData, kpis, categoryData, timeRange, forecast, budgets]);

  // Fire when data key changes (timeRange or KPI values) — only after loading finishes
  useEffect(() => {
    if (dataLoading || !hasData) {
      setAiLoading(false);
      setBriefing(null);
      return;
    }
    if (dataKey === lastCallKey.current) return;

    lastCallKey.current = dataKey;
    void fetchBriefing(false);

    return () => { requestVersion.current++; lastCallKey.current = ''; };
    // fetchBriefing captured via dataKey dependency chain — stable via useCallback
     
  }, [dataKey, dataLoading, hasData]);

  // ── Render guards ─────────────────────────────────────────────────────────
  const hasMCContent = monteCarloData !== undefined;

  if (dataLoading || dismissed) return null;
  if (errored)   return null;  // silent failure — don't break UX
  if (!aiLoading && !briefing && !hasMCContent) return null;

  const severity = calcSeverity(forecast, monteCarloData?.mcLoading || monteCarloData?.mcError ? undefined : monteCarloData?.riskLevel);
  const cfg      = SEVERITY_CONFIG[severity];
  const SevIcon  = cfg.icon;

  return (
    <motion.div
      initial={{ opacity: 0, y: -10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -10 }}
      transition={{ type: 'spring', stiffness: 220, damping: 24 }}
      className={`relative rounded-2xl border overflow-hidden ${className} ${
        severity === 'critical'
          ? 'border-red-500/20 bg-red-950/20'
          : severity === 'warning'
          ? 'border-amber-500/20 bg-amber-950/15'
          : severity === 'ok'
          ? 'border-emerald-500/15 bg-emerald-950/10'
          : 'border-quantum-border bg-quantum-card'
      }`}
      style={{ backdropFilter: 'blur(12px)' }}
    >
      {/* Accent bar */}
      <div className={`h-[2px] w-full ${aiLoading ? 'bg-quantum-accent/60' : cfg.barClass} opacity-70`} />

      {/* Header row */}
      <div
        className="flex items-center gap-3 px-5 py-3.5 cursor-pointer select-none"
        onClick={() => setExpanded(e => !e)}
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setExpanded(x => !x); } }}
        role="button"
        tabIndex={0}
        aria-expanded={expanded}
      >
        <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
          aiLoading ? 'bg-quantum-accentDim animate-pulse' : cfg.badgeClass.split(' ')[0]
        }`}>
          <BrainCircuit className="w-4 h-4 text-quantum-accent" />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-sm font-semibold text-quantum-fg">Briefing IA</span>
            {!aiLoading && briefing && (
              <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cfg.badgeClass}`}>
                <SevIcon className="inline w-3 h-3 mr-1 -mt-0.5" />
                {cfg.label}
              </span>
            )}
          </div>
          {aiLoading && (
            <p className="text-[11px] text-quantum-accent animate-pulse mt-0.5">
              Quantum AI a analisar padrões…
            </p>
          )}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {!aiLoading && hasData && (
            <button
              onClick={e => { e.stopPropagation(); void fetchBriefing(true); }}
              title="Regenerar briefing"
              className="p-1.5 rounded-lg text-quantum-fgMuted hover:text-quantum-accent hover:bg-quantum-accentDim transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          )}
          <button
            onClick={e => { e.stopPropagation(); setDismissed(true); }}
            title="Dispensar"
            className="p-1.5 rounded-lg text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors"
          >
            <X className="w-3.5 h-3.5" />
          </button>
          {expanded
            ? <ChevronUp   className="w-4 h-4 text-quantum-fgMuted" />
            : <ChevronDown className="w-4 h-4 text-quantum-fgMuted" />
          }
        </div>
      </div>

      {/* Body */}
      <AnimatePresence initial={false}>
        {expanded && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.2, ease: 'easeInOut' }}
            className="overflow-hidden"
          >
            <div className="px-5 pb-5 pt-1 border-t border-quantum-border">
              {aiLoading ? (
                /* Skeleton shimmer */
                <div className="py-4 space-y-3">
                  <div className="h-3.5 bg-quantum-border/60 rounded-full animate-pulse w-full" />
                  <div className="h-3.5 bg-quantum-border/60 rounded-full animate-pulse w-5/6" />
                  <div className="h-3.5 bg-quantum-border/60 rounded-full animate-pulse w-4/6" />
                </div>
              ) : (
                <div className="space-y-3 pt-2">
                  {briefing && (
                    <p className="text-sm text-quantum-fg leading-relaxed">{briefing}</p>
                  )}

                  {monteCarloData && (
                    monteCarloData.mcLoading ? (
                      <p className="text-xs text-quantum-fgMuted italic">
                        Coletando dados para ativar previsões...
                      </p>
                    ) : monteCarloData.mcError ? (
                      <p role="status" className="text-xs text-quantum-fgMuted">Simulação probabilística indisponível.</p>
                    ) : monteCarloData.insight ? (
                      <div className="rounded-xl border border-quantum-border/60 bg-quantum-bg/40 p-3 space-y-2">
                        <p className="text-[11px] font-semibold text-quantum-fgMuted">
                          Previsão Monte Carlo · 30 dias
                        </p>
                        <p className="text-sm text-quantum-fg leading-relaxed">
                          {monteCarloData.insight}
                        </p>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-quantum-fgMuted pt-1">
                          <span>
                            Saldo positivo todos os dias:{' '}
                            <span
                              className="font-semibold"
                              style={{
                                color: monteCarloData.riskLevel === 'safe'      ? 'var(--q-success)'
                                     : monteCarloData.riskLevel === 'attention' ? 'var(--q-warning)'
                                     : 'var(--q-danger)',
                              }}
                            >
                              {monteCarloData.survivalRate}%
                            </span>
                          </span>
                          <span>
                            Risco de saldo zero ou negativo:{' '}
                            <span className="font-semibold text-red-400">
                              {monteCarloData.ruinProbability}%
                            </span>
                          </span>
                        </div>
                      </div>
                    ) : null
                  )}
                </div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}
