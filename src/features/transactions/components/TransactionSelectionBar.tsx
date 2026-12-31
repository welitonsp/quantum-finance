// src/features/transactions/components/TransactionSelectionBar.tsx
// Controles de seleção da lista. Os totais ficam em TransactionSummary.
import { CheckSquare, Square, MinusSquare } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';

interface TransactionSelectionBarProps {
  filtered: Transaction[];
  selected: Set<string>;
  allFilteredSelected: boolean;
  someSelected: boolean;
  filterCat: string;
  /** No celular, sem filtro e sem nada marcado, a barra sai para a lista subir. */
  filterActive: boolean;
  onSelectAll: () => void;
  onClearSelected: () => void;
  onSelectByType: (type: 'entrada' | 'saida') => void;
  onSelectByCategory: (cat: string) => void;
}

export function TransactionSelectionBar({
  filtered,
  selected,
  allFilteredSelected,
  someSelected,
  filterCat,
  filterActive,
  onSelectAll,
  onClearSelected,
  onSelectByType,
  onSelectByCategory,
}: TransactionSelectionBarProps) {
  return (
    <div className={`${filterActive || someSelected || allFilteredSelected ? '' : 'max-sm:hidden '}flex items-center gap-3 px-4 md:px-5 py-1.5 bg-quantum-bg/20 border-b border-quantum-border text-xs flex-wrap gap-y-1.5`}>
      <button
        onClick={allFilteredSelected ? onClearSelected : onSelectAll}
        aria-label={allFilteredSelected ? 'Desmarcar resultados' : 'Marcar todos os resultados'}
        title={allFilteredSelected ? 'Desmarcar tudo' : `Marcar todos os ${filtered.length} visíveis`}
        className={`flex items-center gap-1.5 px-2.5 py-1.5 min-h-11 sm:min-h-9 rounded-lg border font-semibold transition-colors shrink-0 ${
          allFilteredSelected
            ? 'bg-quantum-accentDim border-quantum-accent/40 text-quantum-accent'
            : someSelected
            ? 'bg-quantum-bgSecondary border-quantum-accent/20 text-quantum-accent/70'
            : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/20'
        }`}
      >
        {allFilteredSelected
          ? <CheckSquare className="w-3.5 h-3.5" />
          : someSelected
          ? <MinusSquare  className="w-3.5 h-3.5" />
          : <Square       className="w-3.5 h-3.5" />
        }
        <span>
          {allFilteredSelected ? 'Desmarcar' : 'Marcar todos'}
        </span>
        <span className={`px-1.5 py-0.5 rounded-md text-xs font-semibold ${
          allFilteredSelected ? 'bg-quantum-accent/20 text-quantum-accent' : 'bg-quantum-border/60 text-quantum-fgMuted'
        }`}>
          {allFilteredSelected ? selected.size : filtered.length}
        </span>
      </button>

      <div className="ml-auto hidden items-center gap-1.5 shrink-0 sm:flex">
        <span className="text-quantum-fgMuted hidden md:inline">Selecionar:</span>
        <button onClick={() => onSelectByType('entrada')} aria-label="Selecionar entradas" className="text-quantum-accent hover:underline font-semibold">Entradas</button>
        <span className="text-quantum-border">·</span>
        <button onClick={() => onSelectByType('saida')} aria-label="Selecionar saídas" className="text-quantum-red hover:underline font-semibold">Saídas</button>
        {filterCat && (
          <>
            <span className="text-quantum-border">·</span>
            <button onClick={() => onSelectByCategory(filterCat)} aria-label={`Selecionar ${filterCat}`} className="text-quantum-gold hover:underline font-semibold">{filterCat}</button>
          </>
        )}
      </div>
    </div>
  );
}
