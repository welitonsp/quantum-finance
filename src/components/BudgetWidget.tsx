import { useState, useMemo, useEffect, useId, type FormEvent } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  Target, Plus, Trash2, X, TrendingUp,
  ChevronDown, ChevronUp,
  CheckCircle2, AlertTriangle, AlertCircle,
  Sparkles, Check,
  type LucideIcon,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { useBudgets, currentMonthStr, prevMonthStr, BudgetUserError } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { formatCurrency, formatPercent, roundForDisplay } from '../utils/formatters';
import type { Transaction } from '../shared/types/transaction';
import type { BudgetInsight, BudgetWriteData } from '../hooks/useBudgets';
import { fromCentavos, toCentavos } from '../shared/types/money';
import { computeBudgetSuggestions, type BudgetSuggestion } from '../utils/budgetSuggestions';

// ─── Status config ────────────────────────────────────────────────────────────

interface StatusCfg {
  bar:    string;
  badge:  string;
  border: string;
  bg:     string;
  icon:   LucideIcon;
  label:  string;
}

/** `danger` também cobre a projeção do mês: só diz "Excedido" se o gasto já passou. */
function statusLabel(insight: BudgetInsight): string {
  if (insight.status === 'danger' && insight.progress < 1) return 'Deve passar';
  return STATUS_CFG[insight.status].label;
}

const ALERTED_KEY = 'quantum_budget_alerted';

/** Avisos já dados neste mês. Fica no aparelho para não repetir a cada visita. */
function readAlerted(month: string): Set<string> {
  try {
    const saved = JSON.parse(localStorage.getItem(ALERTED_KEY) ?? 'null') as { month?: unknown; ids?: unknown } | null;
    if (saved?.month === month && Array.isArray(saved.ids)) return new Set(saved.ids.filter(id => typeof id === 'string'));
  } catch { /* armazenamento bloqueado ou inválido: avisa de novo */ }
  return new Set();
}

function saveAlerted(month: string, ids: Set<string>): void {
  try { localStorage.setItem(ALERTED_KEY, JSON.stringify({ month, ids: [...ids] })); } catch { /* sem armazenamento */ }
}

const STATUS_CFG: Record<BudgetInsight['status'], StatusCfg> = {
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

// ─── Month options (last 3 + current + next) ──────────────────────────────────

function buildMonthOptions(): { value: string; label: string }[] {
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

const MONTH_OPTIONS = buildMonthOptions();

/** '2026-12' → 'dezembro de 2026'. */
function monthLabel(month: string): string {
  const [year, mon] = month.split('-').map(Number);
  if (!year || !mon) return month;
  return new Date(year, mon - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
}

/** '2026-11' → 'novembro'. */
function monthNameOnly(month: string): string {
  return monthLabel(month).split(' ')[0] ?? month;
}

// ─── Sobra do mês anterior ────────────────────────────────────────────────────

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

function BudgetCard({ insight, onRemove, onToggleCarry }: BudgetCardProps) {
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
            Projeção fim do mês:{' '}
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

// ─── Add budget form (inline, animated) ──────────────────────────────────────

interface AddFormProps {
  /** Categorias de despesa do usuário (padrão + criadas), só os nomes. */
  categories: string[];
  onAdd:    (data: BudgetWriteData) => Promise<void>;
  onClose:  () => void;
}

function AddForm({ categories, onAdd, onClose }: AddFormProps) {
  const [category, setCategory] = useState('');
  const [amount,   setAmount]   = useState('');
  const [month,    setMonth]    = useState(currentMonthStr());
  const [busy,     setBusy]     = useState(false);
  const fieldId = useId();

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!category)           { toast.error('Selecione uma categoria.');              return; }
    let targetAmount: number;
    try {
      const amountCents = toCentavos(amount);
      if (amountCents <= 0) { toast.error('Insira um valor válido maior que zero.'); return; }
      targetAmount = fromCentavos(amountCents);
    } catch {
      toast.error('Insira um valor monetário válido.');
      return;
    }

    setBusy(true);
    try {
      await onAdd({ category, targetAmount, month, period: 'monthly' });
      toast.success(`Orçamento de ${category} criado!`);
      onClose();
    } catch (err) {
      // Só mostra a mensagem quando ela já foi escrita para o usuário (ex.: orçamento duplicado).
      toast.error(err instanceof BudgetUserError ? err.message : 'Erro ao criar orçamento. Tente novamente.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0, height: 0 }}
      animate={{ opacity: 1, height: 'auto' }}
      exit={{ opacity: 0, height: 0 }}
      transition={{ duration: 0.2 }}
      className="overflow-hidden"
    >
      <form
        onSubmit={handleSubmit}
        className="border border-quantum-accent/20 rounded-xl bg-quantum-accent/5 p-4 space-y-3"
      >
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {/* Category */}
          <div>
            <label htmlFor={`${fieldId}-category`} className="text-xs font-semibold text-quantum-fgMuted mb-1.5 block">
              Categoria
            </label>
            <select
              id={`${fieldId}-category`}
              value={category}
              onChange={e => setCategory(e.target.value)}
              className="input-quantum text-sm"
              required
            >
              <option value="">— Selecionar —</option>
              {categories.map(c => (
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </div>

          {/* Amount */}
          <div>
            <label htmlFor={`${fieldId}-amount`} className="text-xs font-semibold text-quantum-fgMuted mb-1.5 block">
              Limite (R$)
            </label>
            <input
              id={`${fieldId}-amount`}
              type="text"
              inputMode="decimal"
              placeholder="500,00"
              value={amount}
              onChange={e => setAmount(e.target.value)}
              className="input-quantum text-sm font-mono"
              required
            />
          </div>

          {/* Month */}
          <div>
            <label htmlFor={`${fieldId}-month`} className="text-xs font-semibold text-quantum-fgMuted mb-1.5 block">
              Mês
            </label>
            <select
              id={`${fieldId}-month`}
              value={month}
              onChange={e => setMonth(e.target.value)}
              className="input-quantum text-sm"
            >
              {MONTH_OPTIONS.map(o => (
                <option key={o.value} value={o.value}>{o.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex gap-2 justify-end pt-1">
          <button
            type="button"
            onClick={onClose}
            className="btn-quantum-secondary flex items-center gap-1.5 text-xs px-3 py-2"
          >
            <X className="w-3.5 h-3.5" /> Cancelar
          </button>
          <button
            type="submit"
            disabled={busy}
            className="btn-quantum-primary flex items-center gap-1.5 text-xs px-4 py-2 disabled:opacity-50 disabled:cursor-not-allowed"
          >
            <Plus className="w-3.5 h-3.5" />
            {busy ? 'Salvando…' : 'Criar Orçamento'}
          </button>
        </div>
      </form>
    </motion.div>
  );
}

// ─── Budget AI Suggestions Modal ─────────────────────────────────────────────

interface SuggestModalProps {
  suggestions:    BudgetSuggestion[];
  onApprove:      (selected: BudgetSuggestion[]) => Promise<void>;
  onClose:        () => void;
}

function SuggestModal({ suggestions, onApprove, onClose }: SuggestModalProps) {
  const [selected,   setSelected]   = useState<Set<string>>(() => new Set(suggestions.map(s => s.category)));
  const [adjustMap,  setAdjustMap]  = useState<Record<string, string>>({});
  const [busy,       setBusy]       = useState(false);

  const toggle = (cat: string) => setSelected(prev => {
    const next = new Set(prev);
    if (next.has(cat)) { next.delete(cat); } else { next.add(cat); }
    return next;
  });

  const getAmount = (s: BudgetSuggestion): string =>
    adjustMap[s.category] ?? fromCentavos(s.suggestedCents).toFixed(2);

  const handleApprove = async () => {
    const toCreate: BudgetSuggestion[] = [];
    for (const s of suggestions) {
      if (!selected.has(s.category)) continue;
      const raw = adjustMap[s.category];
      let cents: number;
      try {
        cents = raw ? toCentavos(raw) : s.suggestedCents;
        if (cents <= 0) { toast.error(`Valor inválido para ${s.category}.`); return; }
      } catch {
        toast.error(`Valor inválido para ${s.category}.`);
        return;
      }
      toCreate.push({ ...s, suggestedCents: cents });
    }
    if (toCreate.length === 0) { toast.error('Selecione pelo menos uma categoria.'); return; }
    setBusy(true);
    try {
      await onApprove(toCreate);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[300] flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        exit={{ opacity: 0, scale: 0.95 }}
        transition={{ type: 'spring', stiffness: 240, damping: 24 }}
        className="bg-white dark:bg-quantum-card w-full max-w-2xl rounded-3xl shadow-2xl border dark:border-quantum-border overflow-hidden"
      >
        {/* Header */}
        <div className="flex items-center gap-3 px-6 py-5 border-b border-quantum-border">
          <div className="w-9 h-9 rounded-xl bg-quantum-accent/10 border border-quantum-accent/25 flex items-center justify-center shrink-0">
            <Sparkles className="w-4.5 h-4.5 text-quantum-accent" />
          </div>
          <div className="flex-1">
            <h2 className="text-base font-semibold text-quantum-fg">Sugestões de Orçamento por IA</h2>
            <p className="text-xs text-quantum-fgMuted">Baseado nos últimos 3 meses. Ajuste os valores antes de confirmar.</p>
          </div>
          <button onClick={onClose} className="p-2 rounded-xl text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors">
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Suggestions list */}
        <div className="p-6 space-y-3 max-h-[60vh] overflow-y-auto">
          {suggestions.length === 0 ? (
            <div className="text-center py-10 text-quantum-fgMuted text-sm">
              Não há dados suficientes nos últimos 3 meses para sugerir orçamentos.
            </div>
          ) : suggestions.map(s => {
            const isSelected = selected.has(s.category);
            return (
              <div
                key={s.category}
                role="checkbox"
                aria-checked={isSelected}
                aria-label={`Incluir orçamento para ${s.category}`}
                tabIndex={0}
                className={`rounded-xl border p-4 transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent/50 ${
                  isSelected
                    ? 'border-quantum-accent/40 bg-quantum-accent/5'
                    : 'border-quantum-border bg-quantum-bgSecondary/30 opacity-60'
                }`}
                onClick={() => toggle(s.category)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle(s.category);
                  }
                }}
              >
                <div className="flex items-start gap-3">
                  <div className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition-colors ${
                    isSelected ? 'bg-quantum-accent border-quantum-accent' : 'border-quantum-border'
                  }`}>
                    {isSelected && <Check className="w-3 h-3 text-white" />}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-3 flex-wrap">
                      <p className="text-sm font-semibold text-quantum-fg">{s.category}</p>
                      <p className="text-xs text-quantum-fgMuted font-mono">
                        Média: {formatCurrency(s.avgCents, { cents: true })}/mês
                      </p>
                    </div>
                    <p className="text-xs text-quantum-fgMuted mt-0.5">{s.reason}</p>
                  </div>
                  {/* Editable amount */}
                  <div className="shrink-0" role="presentation" onClick={e => e.stopPropagation()}>
                    <label htmlFor={`budget-adjust-${s.category}`} className="text-xs font-semibold text-quantum-fgMuted block mb-1">Limite R$</label>
                    <input
                      id={`budget-adjust-${s.category}`}
                      type="text"
                      inputMode="decimal"
                      value={getAmount(s)}
                      onChange={e => setAdjustMap(prev => ({ ...prev, [s.category]: e.target.value }))}
                      className="input-quantum text-sm font-mono w-28 text-right"
                      disabled={!isSelected}
                    />
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="flex justify-between items-center px-6 py-4 border-t border-quantum-border bg-quantum-bgSecondary/30">
          <p className="text-xs text-quantum-fgMuted">
            {selected.size} de {suggestions.length} selecionados
          </p>
          <div className="flex gap-3">
            <button onClick={onClose} className="btn-quantum-secondary text-xs px-4 py-2">
              Cancelar
            </button>
            <button
              onClick={handleApprove}
              disabled={busy || selected.size === 0}
              className="btn-quantum-primary text-xs px-4 py-2 flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <Check className="w-3.5 h-3.5" />
              {busy ? 'Criando…' : `Criar ${selected.size} orçamento${selected.size !== 1 ? 's' : ''}`}
            </button>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

interface Props {
  uid:          string;
  transactions: Transaction[];
  /** Todos os lançamentos já carregaram: libera a conta da sobra do mês anterior. */
  historyComplete?: boolean;
}

export default function BudgetWidget({ uid, transactions, historyComplete = false }: Props) {
  const [showAdd,      setShowAdd]      = useState(false);
  const [filterMon,    setFilterMon]    = useState<string>('all');
  const [collapsed,    setCollapsed]    = useState(false);
  const [showSuggest,  setShowSuggest]  = useState(false);

  const { insights, budgets, loading, addBudget, removeBudget, updateBudget } = useBudgets(uid, transactions, { historyComplete });
  const { categories } = useCategories(uid);
  // Orçamento é teto de gasto: categorias só de receita (Salário, Investimento...) ficam fora.
  const budgetCategories = useMemo(
    () => categories.filter(c => c.type !== 'entrada').map(c => c.name),
    [categories],
  );

  // ── Aviso de 80% e 100%: um só, e uma vez por mês para cada orçamento ─────
  useEffect(() => {
    if (loading) return;
    const month   = currentMonthStr();
    const alerted = readAlerted(month);
    const news: BudgetInsight[] = [];
    for (const insight of insights) {
      if (insight.month !== month || insight.progress < 0.8) continue;
      const key = `${insight.id}-${insight.progress >= 1 ? 100 : 80}`;
      if (alerted.has(key)) continue;
      alerted.add(key);
      news.push(insight);
    }
    if (news.length === 0) return;
    saveAlerted(month, alerted);
    const text = news.map(i => `${i.category} (${formatPercent(i.usedPct, 0)})`).join(', ');
    toast(`Orçamento perto do limite ou acima dele: ${text}.`, { id: 'budget-alert', duration: 6000, icon: '⚠️' });
  }, [insights, loading]);

  // ── Budget AI suggestions ────────────────────────────────────────────────
  const existingCategories = useMemo(
    () => new Set(budgets.filter(b => b.month === currentMonthStr()).map(b => b.category)),
    [budgets],
  );

  const suggestions = useMemo(
    () => computeBudgetSuggestions(transactions, existingCategories),
    [transactions, existingCategories],
  );

  const handleApprove = async (selected: import('../utils/budgetSuggestions').BudgetSuggestion[]) => {
    const month = currentMonthStr();
    await Promise.all(
      selected.map(s => addBudget({
        category:     s.category,
        targetAmount: fromCentavos(s.suggestedCents),
        month,
        period:       'monthly',
      })),
    );
    toast.success(`${selected.length} orçamento${selected.length !== 1 ? 's' : ''} criado${selected.length !== 1 ? 's' : ''}!`);
    setShowSuggest(false);
  };

  // Months that have at least one budget — for the filter strip
  const availableMonths = useMemo(() => {
    const set = new Set(insights.map(i => i.month));
    return [...set].sort((a, b) => b.localeCompare(a)); // newest first
  }, [insights]);

  const visibleInsights = useMemo(
    () => filterMon === 'all' ? insights : insights.filter(i => i.month === filterMon),
    [insights, filterMon],
  );

  const dangerCount  = visibleInsights.filter(i => i.status === 'danger').length;
  const exceededCount = visibleInsights.filter(i => i.progress >= 1).length;
  const atRiskCount  = visibleInsights.filter(i => i.status === 'danger' && i.progress < 1).length;
  const warningCount = visibleInsights.filter(i => i.status === 'warning').length;

  const handleRemove = async (id: string) => {
    try {
      await removeBudget(id);
      toast.success('Orçamento removido.');
    } catch {
      toast.error('Erro ao remover orçamento.');
    }
  };

  const handleToggleCarry = async (insight: BudgetInsight) => {
    try {
      await updateBudget(insight.id, { carryOver: insight.carryOver !== true });
    } catch {
      toast.error('Não foi possível mudar a sobra. Tente de novo.');
    }
  };

  const handleToggleAdd = () => {
    setShowAdd(s => !s);
    setCollapsed(false);
  };

  return (
    <div className="bg-quantum-card border border-quantum-border rounded-xl overflow-hidden">

      {/* ── Header ─────────────────────────────────────────────────── */}
      <div className="flex items-center justify-between px-5 py-4 border-b border-quantum-border">
        <button
          onClick={() => setCollapsed(c => !c)}
          className="flex items-center gap-2.5 group text-left"
        >
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
            dangerCount > 0
              ? 'bg-red-500/10 border border-red-500/30'
              : warningCount > 0
              ? 'bg-amber-500/10 border border-amber-500/30'
              : 'bg-quantum-accent/10 border border-quantum-accent/20'
          }`}>
            <Target className={`w-4 h-4 ${
              dangerCount > 0 ? 'text-red-400' : warningCount > 0 ? 'text-amber-400' : 'text-quantum-accent'
            }`} />
          </div>

          <div>
            <p className="text-sm font-semibold text-quantum-fg group-hover:text-quantum-accent transition-colors">
              Orçamentos
            </p>
            <p className="text-xs text-quantum-fgMuted">
              {insights.length === 0
                ? 'Nenhuma categoria monitorada'
                : `${insights.length} ${insights.length === 1 ? 'categoria' : 'categorias'}`
                  + (exceededCount > 0 ? ` · ${exceededCount} excedida${exceededCount > 1 ? 's' : ''}` : '')
                  + (atRiskCount  > 0 ? ` · ${atRiskCount} ${atRiskCount > 1 ? 'devem' : 'deve'} passar` : '')
                  + (warningCount > 0 ? ` · ${warningCount} em atenção` : '')
              }
            </p>
          </div>

          {collapsed
            ? <ChevronDown className="w-4 h-4 text-quantum-fgMuted ml-1" />
            : <ChevronUp   className="w-4 h-4 text-quantum-fgMuted ml-1" />
          }
        </button>

        <div className="flex items-center gap-2">
          {suggestions.length > 0 && (
            <button
              onClick={() => { setShowSuggest(true); setCollapsed(false); }}
              className="btn-quantum-secondary flex items-center gap-1.5 text-xs px-3 py-2"
              title="Sugerir orçamentos com base nos últimos 3 meses"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Sugerir com IA</span>
            </button>
          )}
          <button
            onClick={handleToggleAdd}
            className="btn-quantum-primary flex items-center gap-1.5 text-xs px-3 py-2"
          >
            {showAdd ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
            {showAdd ? 'Cancelar' : 'Novo'}
          </button>
        </div>
      </div>

      {/* Suggestions modal */}
      <AnimatePresence>
        {showSuggest && (
          <SuggestModal
            suggestions={suggestions}
            onApprove={handleApprove}
            onClose={() => setShowSuggest(false)}
          />
        )}
      </AnimatePresence>

      {/* ── Collapsible body ────────────────────────────────────────── */}
      <AnimatePresence initial={false}>
        {!collapsed && (
          <motion.div
            key="body"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.22 }}
            className="overflow-hidden"
          >
            <div className="p-5 space-y-4">

              {/* Add form */}
              <AnimatePresence>
                {showAdd && (
                  <AddForm
                    categories={budgetCategories}
                    onAdd={async data => { await addBudget(data); }}
                    onClose={() => setShowAdd(false)}
                  />
                )}
              </AnimatePresence>

              {/* Month filter — only when multiple months present */}
              {availableMonths.length > 1 && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-xs font-semibold text-quantum-fgMuted">Mês:</span>
                  <button
                    onClick={() => setFilterMon('all')}
                    className={`px-3 py-1 rounded-xl text-xs font-semibold border transition-colors ${
                      filterMon === 'all'
                        ? 'bg-quantum-accent/20 text-quantum-accent border-quantum-accent/40'
                        : 'bg-quantum-card text-quantum-fgMuted border-quantum-border hover:border-quantum-accent/30'
                    }`}
                  >
                    Todos
                  </button>
                  {availableMonths.map(m => (
                    <button
                      key={m}
                      onClick={() => setFilterMon(m)}
                      className={`px-3 py-1 rounded-xl text-xs font-semibold border transition-colors ${
                        filterMon === m
                          ? 'bg-quantum-accent/20 text-quantum-accent border-quantum-accent/40'
                          : 'bg-quantum-card text-quantum-fgMuted border-quantum-border hover:border-quantum-accent/30'
                      }`}
                    >
                      {monthLabel(m)}
                    </button>
                  ))}
                </div>
              )}

              {/* Cards grid */}
              {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  {[0, 1, 2].map(i => (
                    <div key={i} className="h-28 rounded-xl bg-quantum-bgSecondary animate-pulse" />
                  ))}
                </div>
              ) : visibleInsights.length === 0 ? (
                <div className="py-10 flex flex-col items-center text-center gap-3">
                  <div className="w-12 h-12 rounded-xl bg-quantum-bgSecondary border border-quantum-border flex items-center justify-center">
                    <Target className="w-6 h-6 text-quantum-fgMuted" />
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-quantum-fg">Nenhum orçamento definido</p>
                    <p className="text-xs text-quantum-fgMuted mt-1 max-w-xs leading-relaxed">
                      Crie limites por categoria para acompanhar seus gastos mês a mês.
                    </p>
                  </div>
                </div>
              ) : (
                <motion.div layout className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                  <AnimatePresence>
                    {visibleInsights.map(insight => (
                      <BudgetCard
                        key={insight.id}
                        insight={insight}
                        onRemove={handleRemove}
                        onToggleCarry={handleToggleCarry}
                      />
                    ))}
                  </AnimatePresence>
                </motion.div>
              )}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
