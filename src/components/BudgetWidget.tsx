import { useState, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Target, Plus, X, ChevronDown, ChevronUp, Sparkles } from 'lucide-react';
import toast from 'react-hot-toast';
import { useBudgets, currentMonthStr } from '../hooks/useBudgets';
import { useCategories } from '../hooks/useCategories';
import { formatPercent } from '../utils/formatters';
import type { Transaction } from '../shared/types/transaction';
import type { BudgetInsight } from '../hooks/useBudgets';
import { fromCentavos } from '../shared/types/money';
import { computeBudgetSuggestions } from '../utils/budgetSuggestions';

import { AddForm } from './budget/AddBudgetForm';
import { BudgetCard } from './budget/BudgetCard';
import { SuggestModal } from './budget/SuggestModal';
import { monthLabel, readAlerted, saveAlerted } from './budget/budgetDisplay';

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
                    categoryGroups={categories}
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
                <div className="quantum-fill-row [--fill-min:17rem]">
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
                <motion.div layout className="quantum-fill-row [--fill-min:17rem]">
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
