import { CheckCircle2, AlertTriangle, AlertCircle, type LucideIcon } from 'lucide-react';
import type { BudgetInsight } from '../../hooks/useBudgets';

export interface StatusCfg {
  bar:    string;
  badge:  string;
  border: string;
  bg:     string;
  icon:   LucideIcon;
  label:  string;
}

/** `danger` também cobre a projeção do mês: só diz "Excedido" se o gasto já passou. */
export function statusLabel(insight: BudgetInsight): string {
  if (insight.status === 'danger' && insight.progress < 1) return 'Deve passar';
  return STATUS_CFG[insight.status].label;
}

export const ALERTED_KEY = 'quantum_budget_alerted';

/** Avisos já dados neste mês. Fica no aparelho para não repetir a cada visita. */
export function readAlerted(month: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTED_KEY) ?? 'null') as { month?: unknown; ids?: unknown } | null;
    if (saved?.month === month && Array.isArray(saved.ids)) return new Set(saved.ids.filter(id => typeof id === 'string'));
  } catch { /* armazenamento bloqueado ou inválido: avisa de novo */ }
  return new Set();
}

export function saveAlerted(month: string, ids: Set<string>): void {
  try { localStorage.setItem(ALERTED_KEY, JSON.stringify({ month, ids: [...ids] })); } catch { /* sem armazenamento */ }
}

export const STATUS_CFG: Record<BudgetInsight['status'], StatusCfg> = {
  success: {
    bar:    'bg-emerald-500',
    badge:  'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    border: 'border-quantum-border',
    bg:     'bg-quantum-card',
    icon:   CheckCircle2,
    label:  'Dentro do limite',
  },
  warning: {
    bar:    'bg-amber-500',
    badge:  'text-amber-400 border-amber-500/30 bg-amber-500/10',
    border: 'border-amber-500/25',
    bg:     'bg-amber-950/10',
    icon:   AlertCircle,
    label:  'Atenção',
  },
  danger: {
    bar:    'bg-red-600',
    badge:  'text-red-400 border-red-500/30 bg-red-500/10',
    border: 'border-red-500/25',
    bg:     'bg-red-950/10',
    icon:   AlertTriangle,
    label:  'Excedido',
  },
};

// Meses do seletor: os 3 últimos, o atual e o próximo. ──────────────────────────────────

export function buildMonthOptions(): { value: string; label: string }[] {
  const now  = new Date();
  const opts: { value: string; label: string }[] = [];
  for (let i = -3; i <= 1; i++) {
    const d     = new Date(now.getFullYear(), now.getMonth() + i, 1);
    const value = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    const raw   = d.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
    opts.push({ value, label: raw.charAt(0).toUpperCase() + raw.slice(1) });
  }
  return opts;
}

export const MONTH_OPTIONS = buildMonthOptions();

/** '2026-12' → 'dezembro de 2026'. */
export function monthLabel(month: string): string {
  const [year, mon] = month.split('-').map(Number);
  if (!year || !mon) return month;
  return new Date(year, mon - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

/** '2026-11' → 'novembro'. */
export function monthNameOnly(month: string): string {
  return monthLabel(month).split(' ')[0] ?? month;
}
