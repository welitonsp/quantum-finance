import CountUp from 'react-countup';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { SpendingPower } from '../../hooks/useSpendingPower';

interface Props {
  power: SpendingPower;
  /** Days remaining in current month — if provided, shows daily spending rate. */
  remainingDays?: number;
}

const ZONE_CONFIG = {
  safe:    { bg: 'bg-emerald-500/10', border: 'border-emerald-500/25', text: 'text-[var(--q-badge-success-fg)]', label: 'Estimativa disponível'  },
  caution: { bg: 'bg-amber-500/10',   border: 'border-amber-500/25',   text: 'text-[var(--q-badge-warning-fg)]',   label: 'Atenção'      },
  danger:  { bg: 'bg-red-500/10',     border: 'border-red-500/25',     text: 'text-[var(--q-badge-danger-fg)]',     label: 'Comprometido' },
} as const;

export function SpendingPowerBadge({ power, remainingDays }: Props) {
  const cfg = ZONE_CONFIG[power.zone];
  const isNegative = power.availableCents < 0;
  const absCents = Math.abs(power.availableCents) as Centavos;
  const displayBRL = absCents / 100;

  return (
    <div className={`h-full rounded-2xl border p-5 ${cfg.bg} ${cfg.border}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-semibold text-quantum-fg">Posso gastar hoje?</h2>
        <span className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cfg.border} ${cfg.bg} ${cfg.text}`}>
          {cfg.label}
        </span>
      </div>
      <p className={`font-mono text-[clamp(24px,2.3vw,36px)] font-semibold tabular-nums [overflow-wrap:anywhere] ${cfg.text}`}>
        {isNegative && <span className="mr-0.5">−</span>}
        <CountUp
          end={displayBRL}
          duration={1.5}
          separator="."
          decimal=","
          decimals={2}
          prefix="R$ "
        />
      </p>
      {remainingDays && remainingDays > 0 && power.availableCents > 0 && (
        <p className="text-xs text-quantum-fgMuted [overflow-wrap:anywhere] mt-1">
          {formatBRL(Math.floor(power.availableCents / remainingDays) as Centavos)}/dia por {remainingDays} dias restantes
        </p>
      )}
      <p className="mt-2 text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">Estimativa com base no saldo e nos compromissos registrados.</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">
          Saldo <span className="font-semibold text-quantum-fg">{formatBRL(power.saldoCents)}</span>
        </span>
        {power.pendingCommitmentsCents > 0 && (
          <span className="text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">
            Fixos <span className="font-semibold text-[var(--q-badge-danger-fg)]">−{formatBRL(power.pendingCommitmentsCents)}</span>
          </span>
        )}
        {power.cardInvoiceCents > 0 && (
          <span className="text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">
            Fatura <span className="font-semibold text-[var(--q-badge-danger-fg)]">−{formatBRL(power.cardInvoiceCents)}</span>
          </span>
        )}
      </div>
    </div>
  );
}
