import React, { useState, useId } from 'react';
import { motion } from 'framer-motion';
import toast from 'react-hot-toast';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import type { CreditCard as CreditCardType, CreditCardWithMetrics } from '../../../shared/types/transaction';
import type { MoneyInput } from '../../../shared/types/money';
import { modulePrimaryButton } from '../../../shared/components/ui/ModuleLayout';

interface CardFormData {
  name:       string;
  limit:      number | string;
  closingDay: number;
  dueDay:     number;
  color:      string;
  active:     boolean;
}

export type CreditCardFormPayload = Omit<CreditCardType, 'id' | 'limit'> & {
  limit: MoneyInput;
};

const CARD_COLORS = [
  ['#00E68A', 'Verde'], ['#A855F7', 'Roxo'], ['#06B6D4', 'Ciano'], ['#FFB800', 'Amarelo'],
  ['#FF4757', 'Vermelho'], ['#3B82F6', 'Azul'], ['#F43F5E', 'Rosa'],
] as const;

interface CardFormProps {
  initial?: CreditCardWithMetrics | null;
  onSave:   (data: CreditCardFormPayload) => void;
  onCancel: () => void;
}
export function CardForm({ initial, onSave, onCancel }: CardFormProps) {
  const fieldId = useId();
  const [form, setForm] = useState<CardFormData>({
    name:       initial?.name       ?? '',
    limit:      initial ? fromCentavos(initial.limit) : '',
    closingDay: initial?.closingDay ?? 1,
    dueDay:     initial?.dueDay     ?? 10,
    color:      initial?.color      ?? '#00E68A',
    active:     initial?.active     !== false,
  });

  const set = <K extends keyof CardFormData>(k: K, v: CardFormData[K]) =>
    setForm(f => ({ ...f, [k]: v }));

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.limit) {
      toast.error('Preencha nome e limite.');
      return;
    }
    onSave({ ...form, name: form.name.trim(), limit: String(form.limit).trim() });
  };

  return (
    <motion.form
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      onSubmit={handleSubmit}
      className="space-y-4"
    >
      <div>
        <label htmlFor={`${fieldId}-name`} className="text-xs text-quantum-fgMuted mb-1.5 block">Nome do Cartão</label>
        <input
          id={`${fieldId}-name`}
          className="input-quantum"
          placeholder="Ex: Nubank Platinum"
          value={form.name}
          onChange={e => set('name', e.target.value)}
          required
        />
      </div>
      <div>
        <label htmlFor={`${fieldId}-limit`} className="text-xs text-quantum-fgMuted mb-1.5 block">Limite (R$)</label>
        <input
          id={`${fieldId}-limit`}
          className="input-quantum"
          type="number"
          placeholder="5000.00"
          value={form.limit}
          onChange={e => set('limit', e.target.value)}
          required min="1" step="0.01"
        />
      </div>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div>
          <label htmlFor={`${fieldId}-closing`} className="text-xs text-quantum-fgMuted mb-1.5 block">Dia de Fecho</label>
          <input
            id={`${fieldId}-closing`}
            className="input-quantum"
            type="number" min="1" max="31"
            value={form.closingDay}
            onChange={e => set('closingDay', Number(e.target.value))}
          />
        </div>
        <div>
          <label htmlFor={`${fieldId}-due`} className="text-xs text-quantum-fgMuted mb-1.5 block">Dia de Vencimento</label>
          <input
            id={`${fieldId}-due`}
            className="input-quantum"
            type="number" min="1" max="31"
            value={form.dueDay}
            onChange={e => set('dueDay', Number(e.target.value))}
          />
        </div>
      </div>
      <div>
        <span className="text-xs text-quantum-fgMuted mb-2 block">Cor do Cartão</span>
        <div className="flex flex-wrap gap-2" role="group" aria-label="Cor do cartão">
          {CARD_COLORS.map(([c, label]) => (
            <button
              key={c}
              type="button"
              aria-label={label}
              aria-pressed={form.color === c}
              onClick={() => set('color', c)}
              className="h-11 w-11 rounded-lg border-2 transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-quantum-accent"
              style={{
                background:  c,
                borderColor: form.color === c ? 'white' : 'transparent',
                boxShadow:   form.color === c ? `0 0 12px ${c}80` : 'none',
              }}
            />
          ))}
        </div>
      </div>
      <div className="flex flex-wrap gap-2 pt-2">
        <button type="button" onClick={onCancel} className="flex-1 py-2.5 bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted rounded-xl text-sm font-semibold hover:text-quantum-fg transition-colors">
          Cancelar
        </button>
        <button type="submit" className={`flex-1 ${modulePrimaryButton}`}>
          {initial ? 'Salvar Alterações' : 'Adicionar Cartão'}
        </button>
      </div>
    </motion.form>
  );
}
