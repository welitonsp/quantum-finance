// src/features/transactions/components/GroupHeader.tsx
import { formatCurrency } from '../../../utils/formatters';

interface GroupHeaderProps {
  label:         string;
  count:         number;
  totalInCents:  number;
  totalOutCents: number;
  netCents:      number;
}

export function GroupHeader({ label, count, totalInCents, totalOutCents, netCents }: GroupHeaderProps) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 pt-3 pb-1.5 px-1">
      <span className="text-[13px] font-semibold tracking-tight text-quantum-fg whitespace-nowrap">{label}</span>
      <div className="hidden sm:block flex-1 h-px bg-quantum-border" />
      <span className="ml-auto sm:ml-0 whitespace-nowrap text-[11px] text-quantum-fgMuted font-mono">{count} reg.</span>
      {totalInCents > 0 && (
        <span className="whitespace-nowrap text-[11px] text-[var(--q-badge-success-fg)] font-mono font-semibold">
          +{formatCurrency(totalInCents, { cents: true })}
        </span>
      )}
      {totalOutCents > 0 && (
        <span className="whitespace-nowrap text-[11px] text-[var(--q-badge-danger-fg)] font-mono font-semibold">
          -{formatCurrency(totalOutCents, { cents: true })}
        </span>
      )}
      <span className={`whitespace-nowrap text-[11px] font-mono font-semibold ${netCents >= 0 ? 'text-[var(--q-badge-success-fg)]' : 'text-[var(--q-badge-danger-fg)]'}`}>
        {netCents >= 0 ? '+' : ''}{formatCurrency(netCents, { cents: true })}
      </span>
    </div>
  );
}
