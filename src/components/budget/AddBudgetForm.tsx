import { useState, useId, type FormEvent } from 'react';
import CategoryOptions from '../../shared/components/CategoryOptions';
import type { GroupedCategoryLike } from '../../shared/data/categoryCatalog';
import { motion } from 'framer-motion';
import { Plus, X } from 'lucide-react';
import toast from 'react-hot-toast';
import { currentMonthStr, BudgetUserError } from '../../hooks/useBudgets';
import type { BudgetWriteData } from '../../hooks/useBudgets';
import { fromCentavos, toCentavos } from '../../shared/types/money';

import { MONTH_OPTIONS } from './budgetDisplay';

interface AddFormProps {
  /** Categorias de despesa do usuário (padrão + criadas), só os nomes. */
  categories: string[];
  /** Categorias da pessoa, para separar as opções por grupo. */
  categoryGroups?: ReadonlyArray<GroupedCategoryLike>;
  onAdd:    (data: BudgetWriteData) => Promise<void>;
  onClose:  () => void;
}

export function AddForm({ categories, categoryGroups, onAdd, onClose }: AddFormProps) {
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
              <CategoryOptions names={categories} categories={categoryGroups} />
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
