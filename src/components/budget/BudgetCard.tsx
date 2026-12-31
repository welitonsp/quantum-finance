import { useState } from 'react';
import { motion } from 'framer-motion';
import { Trash2, TrendingUp } from 'lucide-react';
import { currentMonthStr, prevMonthStr } from '../../hooks/useBudgets';
import { formatCurrency, formatPercent, roundForDisplay } from '../../utils/formatters';
import type { BudgetInsight } from '../../hooks/useBudgets';
import { fromCentavos } from '../../shared/types/money';

import { STATUS_CFG, monthLabel, monthNameOnly, statusLabel } from './budgetDisplay';

/** O que mostrar no lugar do valor quando não há sobra a somar. */
function noCarryText(insight: BudgetInsight, prev: string): string {
  switch (insight.noCarryReason) {
    case 'history-loading': return 'Conferindo os lançamentos…';
    case 'month-open':      return `Entra quando ${prev} terminar`;
    case 'no-entries':      return `Sem lançamentos de ${prev}`;
    case 'no-previous':     return `Sem limite em ${prev}`;
    default:                return `Nada sobrou de ${prev}`;
  }
}

function CarryOverRow({ insight, onToggle }: { insight: BudgetInsight; onToggle: (insight: BudgetInsight) => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const prev = monthNameOnly(prevMonthStr(insight.month));
  const on = insight.carryOver === true;

  if (insight.month < currentMonthStr()) {
    return insight.carriedCents > 0
      ? <p className="mt-1.5 text-xs text-quantum-fgMuted">Inclui {formatCurrency(insight.carriedCents, { cents: true })} de {prev}</p>
      : null;
  }
  // Desligado, só aparece quando há o que somar agora ou depois que o mês fechar.
  if (!on && insight.availableCents <= 0 && insight.noCarryReason !== 'month-open') return null;

  const toggle = async () => {
    setBusy(true);
    try { await onToggle(insight); } finally { setBusy(false); }
  };

  return (
    <label className="mt-1.5 flex min-h-11 cursor-pointer items-center gap-2.5 border-t border-quantum-border pt-1.5 text-xs">
      <input
        type="checkbox"
        checked={on}
        disabled={busy}
        onChange={() => void toggle()}
        aria-label={`Somar a sobra de ${prev} em ${insight.category}`}
        className="h-5 w-5 shrink-0 accent-blue-500"
      />
      <span className="min-w-0 flex-1 text-quantum-fg">Somar a sobra de {prev}</span>
      <span className={`shrink-0 text-right ${on && insight.carriedCents > 0 ? 'font-semibold text-emerald-400' : 'text-quantum-fgMuted'}`}>
        {insight.availableCents > 0
          ? `${on ? '+ ' : ''}${formatCurrency(insight.availableCents, { cents: true })}`
          : noCarryText(insight, prev)}
      </span>
    </label>
  );
}

// ─── Budget card ──────────────────────────────────────────────────────────────

interface BudgetCardProps {
  insight:  BudgetInsight;
  onRemove: (id: string) => void;
  onToggleCarry: (insight: BudgetInsight) => Promise<void>;
}

export function BudgetCard({ insight, onRemove, onToggleCarry }: BudgetCardProps) {
  const cfg          = STATUS_CFG[insight.status];
  const Icon         = cfg.icon;
  const pctDisplay   = formatPercent(insight.usedPct, 0);
  const isCurrentMon = insight.month === currentMonthStr();
  const showProj     = isCurrentMon && insight.projectedSpend > insight.spent + 0.01;

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ type: 'spring', stiffness: 280, damping: 24 }}
      className={`relative rounded-xl border p-4 transition-colors duration-300 ${cfg.border} ${cfg.bg}`}
    >
      {/* Header */}
      <div className="flex items-start justify-between gap-2 mb-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm font-semibold text-quantum-fg truncate">{insight.category}</p>
          <p className="text-xs text-quantum-fgMuted mt-0.5">{monthLabel(insight.month)}</p>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border inline-flex items-center gap-1 ${cfg.badge}`}>
            <Icon className="w-2.5 h-2.5" />
            {statusLabel(insight)}
          </span>
          <button
            onClick={() => onRemove(insight.id)}
            aria-label={`Remover orçamento de ${insight.category}`}
            className="-my-2.5 -mr-2 grid h-11 w-11 place-items-center text-quantum-fgMuted hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Progress bar — visually clamped at 100% regardless of overrun */}
      <div className="h-1.5 w-full rounded-full overflow-hidden bg-quantum-border/50 mb-2.5">
        <div
          className={`h-full rounded-full ${cfg.bar}`}
          style={{ width: `${Math.min(insight.progress * 100, 100)}%` }}
        />
      </div>

      {/* Spent / Target */}
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-xs mb-1">
        <span>
          <span className="font-semibold text-quantum-fg">{formatCurrency(insight.spent)}</span>
          <span className="text-quantum-fgMuted"> / {formatCurrency(insight.limitAmount)}</span>
          <span className="text-quantum-fgMuted ml-1">({pctDisplay})</span>
        </span>
        <span className={`font-semibold ${insight.remaining >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
          {insight.remaining >= 0
            ? `Restam ${formatCurrency(insight.remaining)}`
            : `Passou ${formatCurrency(Math.abs(insight.remaining))}`}
        </span>
      </div>

      {/* Projection — current month only, when projection > actual */}
      {showProj && (
        <div className="flex items-center gap-1 text-xs text-quantum-fgMuted mt-1.5">
          <TrendingUp className="w-3 h-3 shrink-0" />
          <span>
            {insight.projectionWins ? 'Projeção pelo histórico' : 'Projeção fim do mês:'}{' '}
            <span className={`font-semibold ${insight.projectedSpend > insight.limitAmount ? 'text-red-400' : 'text-amber-400'}`}>
              {formatCurrency(insight.projectedSpend)}
            </span>
          </span>
        </div>
      )}

      {/* vs Mês Anterior — only when we have previous month data */}
      {insight.vsLastMonthPct !== null && (
        <div className="flex items-center gap-1 text-xs text-quantum-fgMuted mt-1">
          <TrendingUp className={`w-3 h-3 shrink-0 ${roundForDisplay(insight.vsLastMonthPct, 0) > 0 ? 'text-red-400 rotate-0' : 'text-emerald-400 rotate-180'}`} />
          <span>
            Em relação ao mês anterior:{' '}
            <span className={`font-semibold ${roundForDisplay(insight.vsLastMonthPct, 0) > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
              {roundForDisplay(insight.vsLastMonthPct, 0) > 0 ? '+' : ''}{formatPercent(insight.vsLastMonthPct, 0)}
            </span>
            <span className="ml-1">({formatCurrency(fromCentavos(insight.prevMonthSpentCents))})</span>
          </span>
        </div>
      )}

      <CarryOverRow insight={insight} onToggle={onToggleCarry} />
    </motion.div>
  );
}
