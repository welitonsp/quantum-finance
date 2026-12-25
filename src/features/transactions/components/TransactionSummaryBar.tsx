// src/features/transactions/components/TransactionSummaryBar.tsx
// Barra de resumo persistente (total, entradas, saídas, saldo) + controles de seleção
import { CheckSquare, Square, MinusSquare } from 'lucide-react';
import { formatCurrency } from '../../../utils/formatters';
import type { Transaction } from '../../../shared/types/transaction';

interface Stats {
  count: number;
  totalInCents: number;
  totalOutCents: number;
  investedCents?: number;
  netCents: number;
}

interface TransactionSummaryBarProps {
  stats: Stats;
  filtered: Transaction[];
  selected: Set<string>;
  allFilteredSelected: boolean;
  someSelected: boolean;
  filterCat: string;
  loadedCount?: number | undefined;
  /** Sem filtro, os totais repetem o resumo do período logo acima (some no celular). */
  isFiltered?: boolean;
  onSelectAll: () => void;
  onClearSelected: () => void;
  onSelectByType: (type: 'entrada' | 'saida') => void;
  onSelectByCategory: (cat: string) => void;
}

export function TransactionSummaryBar({
  stats,
  filtered,
  selected,
  allFilteredSelected,
  someSelected,
  filterCat,
  loadedCount,
  isFiltered = true,
  onSelectAll,
  onClearSelected,
  onSelectByType,
  onSelectByCategory,
}: TransactionSummaryBarProps) {
  return (
    <div className="flex items-center gap-3 px-4 md:px-5 py-3 bg-quantum-bg/20 border-b border-quantum-border text-xs flex-wrap gap-y-1.5">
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

      <span className="text-quantum-fgMuted shrink-0">
        <span className="font-semibold text-quantum-fg">{stats.count}</span> {stats.count === 1 ? 'lançamento na lista' : 'lançamentos na lista'}
      </span>
      {loadedCount !== undefined && (
        <>
              <span className="text-quantum-fgMuted shrink-0">
            Carregadas: <span className="font-semibold text-quantum-fg">{loadedCount}</span>
          </span>
        </>
      )}
      <div className={`${isFiltered ? 'flex' : 'hidden sm:flex'} flex-wrap items-center gap-x-3 gap-y-1`}>
      <span className="text-quantum-fgMuted shrink-0">
        Entradas: <span className="font-semibold text-quantum-accent">{formatCurrency(stats.totalInCents, { cents: true })}</span>
      </span>
      <span className="text-quantum-fgMuted shrink-0">
        Saídas: <span className="font-semibold text-quantum-red">{formatCurrency(stats.totalOutCents, { cents: true })}</span>
      </span>
      {(stats.investedCents ?? 0) !== 0 && (
        <>
              <span className="text-quantum-fgMuted shrink-0" title="Aplicações menos resgates: não contam como entrada nem saída">
            Investido: <span className="font-semibold text-quantum-fg">{formatCurrency(stats.investedCents ?? 0, { cents: true })}</span>
          </span>
        </>
      )}
      <span className="text-quantum-fgMuted shrink-0">
        Saldo: <span className={`font-semibold ${stats.netCents >= 0 ? 'text-quantum-accent' : 'text-quantum-red'}`}>
          {stats.netCents >= 0 ? '+' : ''}{formatCurrency(stats.netCents, { cents: true })}
        </span>
      </span>
      </div>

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
