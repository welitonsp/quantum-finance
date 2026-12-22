import { ArrowUpRight } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { SpendingPower } from '../../hooks/useSpendingPower';

type SourcePage = 'accounts' | 'recurring' | 'cards';
interface Props {
  power: SpendingPower;
  /** Days remaining in current month — if provided, shows daily spending rate. */
  remainingDays?: number;
  onOpenSource?: (page: SourcePage) => void;
  onOpenForecast?: () => void;
}

const ZONE_CONFIG = {
  safe:    { bg: 'bg-emerald-500/10', border: 'border-emerald-500/25', text: 'text-[var(--q-badge-success-fg)]', label: 'Estimativa disponível'  },
  caution: { bg: 'bg-amber-500/10',   border: 'border-amber-500/25',   text: 'text-[var(--q-badge-warning-fg)]',   label: 'Atenção'      },
  danger:  { bg: 'bg-red-500/10',     border: 'border-red-500/25',     text: 'text-[var(--q-badge-danger-fg)]',     label: 'Comprometido' },
} as const;

export function SpendingPowerBadge({ power, remainingDays, onOpenSource, onOpenForecast }: Props) {
  const cfg = ZONE_CONFIG[power.zone];
  const isNegative = power.availableCents < 0;
  const reserved = power.reservedCents ?? 0;
  const absCents = Math.abs(power.availableCents) as Centavos;

  return (
    <div className={`h-full rounded-xl border p-4 ${cfg.bg} ${cfg.border}`}>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-quantum-fg">Posso gastar hoje?</h2>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${cfg.border} ${cfg.bg} ${cfg.text}`}>
          {cfg.label}
        </span>
      </div>
      <p className={`font-mono text-[clamp(24px,2.3vw,36px)] font-semibold tabular-nums [overflow-wrap:anywhere] ${cfg.text}`}>
        {isNegative && <span className="mr-0.5">−</span>}
        {formatBRL(absCents)}
      </p>
      {remainingDays && remainingDays > 0 && power.availableCents > 0 && (
        <p className="text-xs text-quantum-fgMuted [overflow-wrap:anywhere] mt-1">
          {formatBRL(Math.floor(power.availableCents / remainingDays) as Centavos)}/dia por {remainingDays} {remainingDays === 1 ? 'dia restante' : 'dias restantes'} (referência, não limite seguro)
        </p>
      )}
      <p className="mt-2 text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">Estimativa após os fixos e faturas considerados abaixo; não é a previsão de fechamento do mês.</p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">
        <SourceAmount label={reserved ? 'Conta corrente' : 'Saldo'} destination="Contas" page="accounts" amount={formatBRL(power.saldoCents)} onOpenSource={onOpenSource} />
        {power.pendingCommitmentsCents > 0 && (
          <SourceAmount label="Fixos" destination="Despesas Fixas" page="recurring"
            amount={`−${formatBRL(power.pendingCommitmentsCents)}`} deduction onOpenSource={onOpenSource} />
        )}
        {power.cardInvoiceCents > 0 && (
          <SourceAmount label="Fatura" destination="Cartões" page="cards"
            amount={`−${formatBRL(power.cardInvoiceCents)}`} deduction onOpenSource={onOpenSource} />
        )}
      </div>
      {reserved > 0 && (
        <p className="mt-1 text-xs text-quantum-fgMuted [overflow-wrap:anywhere]">
          Fora da conta: {formatBRL(reserved as Centavos)} em poupança e investimentos.
        </p>
      )}
      {power.pendingCommitments.length > 0 && (
        <details className="mt-2 border-t border-quantum-border pt-1">
          <summary className="min-h-11 cursor-pointer rounded py-3 text-xs font-medium text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
            Ver despesas fixas que entraram no cálculo
          </summary>
          <ul className="mb-1 divide-y divide-quantum-border text-xs text-quantum-fgMuted">
            {power.pendingCommitments.map(item => (
              <li key={item.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
                <span className="min-w-0 [overflow-wrap:anywhere]">{item.label}</span>
                <span className="tabular-nums">{formatBRL(item.amountCents)}</span>
              </li>
            ))}
          </ul>
        </details>
      )}
      {onOpenForecast && (
        <button type="button" onClick={onOpenForecast}
          className="mt-2 flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-quantum-border bg-quantum-card px-3 py-2 text-left text-xs font-semibold text-quantum-fg hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
          Consultar projeções no Gêmeo Financeiro
          <ArrowUpRight className="h-4 w-4 shrink-0" aria-hidden="true" />
        </button>
      )}
    </div>
  );
}


function SourceAmount({ label, destination, page, amount, deduction, onOpenSource }: {
  label: string; destination: string; page: SourcePage; amount: string; deduction?: boolean;
  onOpenSource?: Props['onOpenSource'];
}) {
  const content = <>{label}{' '}
    <span className={`font-semibold ${deduction ? 'text-[var(--q-badge-danger-fg)]' : 'text-quantum-fg'}`}>{amount}</span></>;
  const style = 'min-w-0 text-xs text-quantum-fgMuted [overflow-wrap:anywhere]';
  if (!onOpenSource) return <span className={style}>{content}</span>;
  return <button type="button" aria-label={`${label} ${amount} · conferir em ${destination}`}
    className={`${style} min-h-11 rounded text-left underline underline-offset-4 decoration-quantum-border hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent`}
    onClick={() => onOpenSource(page)}>
    {content}
  </button>;
}
