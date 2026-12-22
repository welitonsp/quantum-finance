// src/features/transactions/components/GroupHeader.tsx
import { formatCurrency } from '../../../utils/formatters';

interface GroupHeaderProps {
  label:         string;
  count:         number;
  totalInCents:  number;
  totalOutCents: number;
  netCents:      number;
}

/** O resultado só aparece quando há entradas e saídas; senão repetiria o mesmo valor. */
export function GroupHeader({ label, count, totalInCents, totalOutCents, netCents }: GroupHeaderProps) {
  const showNet = totalInCents > 0 && totalOutCents > 0;
  // No celular cabe um valor só: com os dois tipos, fica o resultado.
  const partial = showNet ? 'hidden sm:inline' : '';
  return (
    <div className="flex items-center gap-3 py-2 px-1">
      <span className="text-xs font-semibold text-quantum-fg whitespace-nowrap">{label}</span>
      <div className="flex-1 h-px bg-quantum-border" />
      <span className="hidden sm:inline text-xs text-quantum-fgMuted whitespace-nowrap">{count} {count === 1 ? 'lançamento' : 'lançamentos'}</span>
      {totalInCents > 0 && (
        <span className={`${partial} text-xs text-quantum-accent font-mono font-semibold whitespace-nowrap`}>
          +{formatCurrency(totalInCents, { cents: true })}
        </span>
      )}
      {totalOutCents > 0 && (
        <span className={`${partial} text-xs text-quantum-red font-mono font-semibold whitespace-nowrap`}>
          -{formatCurrency(totalOutCents, { cents: true })}
        </span>
      )}
      {(showNet || (totalInCents <= 0 && totalOutCents <= 0)) && (
        <span className={`text-xs font-mono font-semibold whitespace-nowrap ${netCents >= 0 ? 'text-quantum-accent' : 'text-quantum-red'}`}>
          {netCents > 0 ? '+' : ''}{formatCurrency(netCents, { cents: true })}
        </span>
      )}
    </div>
  );
}
