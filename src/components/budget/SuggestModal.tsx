import { useState } from 'react';
import { motion } from 'framer-motion';
import { X, Sparkles, Check } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatCurrency } from '../../utils/formatters';
import { fromCentavos, toCentavos } from '../../shared/types/money';
import { type BudgetSuggestion } from '../../utils/budgetSuggestions';

interface SuggestModalProps {
  suggestions:    BudgetSuggestion[];
  onApprove:      (selected: BudgetSuggestion[]) => Promise<void>;
  onClose:        () => void;
}

export function SuggestModal({ suggestions, onApprove, onClose }: SuggestModalProps) {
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
