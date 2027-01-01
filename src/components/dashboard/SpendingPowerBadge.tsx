import { ArrowUpRight } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { SpendingPower } from '../../hooks/useSpendingPower';

type SourcePage = 'accounts' | 'contas-a-pagar' | 'cards';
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
  const hasDebt = (power.debtCommitmentsCents ?? 0) > 0;
  const absCents = Math.abs(power.availableCents) as Centavos;

  return (
    <div className="flex h-full flex-col rounded-xl border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-quantum-fg">Posso gastar hoje?</h2>
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${cfg.border} ${cfg.bg} ${cfg.text}`}>
          {cfg.label}
        </span>
      </div>
      <p className={`text-[28px] font-semibold leading-8 tabular-nums [overflow-wrap:anywhere] ${cfg.text}`}>
        {isNegative && <span className="mr-0.5">−</span>}
        {formatBRL(absCents)}
      </p>
      {remainingDays !== undefined && remainingDays > 0 && power.availableCents > 0 && (
        <p className="mt-1 text-[13px] text-quantum-fgMuted [overflow-wrap:anywhere]">
          {formatBRL(Math.floor(power.availableCents / remainingDays) as Centavos)}/dia por {remainingDays} {remainingDays === 1 ? 'dia restante' : 'dias restantes'}
        </p>
      )}
      <div className="my-2 grid grid-cols-[repeat(auto-fit,minmax(6rem,1fr))] gap-x-3">
        <SourceAmount label={reserved ? 'Conta corrente' : 'Saldo'} destination="Contas" page="accounts" amount={formatBRL(power.saldoCents)} onOpenSource={onOpenSource} />
        {power.pendingCommitmentsCents > 0 && (
          <SourceAmount label={hasDebt ? "Contas e parcelas" : "Fixos"} destination="Contas a pagar" page="contas-a-pagar"
            amount={`−${formatBRL(power.pendingCommitmentsCents)}`} deduction onOpenSource={onOpenSource} />
        )}
        {power.cardInvoiceCents > 0 && (
          <SourceAmount label="Fatura" destination="Cartões" page="cards"
            amount={`−${formatBRL(power.cardInvoiceCents)}`} deduction onOpenSource={onOpenSource} />
        )}
      </div>
      <details className="mt-1 border-t border-quantum-border">
        <summary className="min-h-11 cursor-pointer rounded py-3 text-[13px] font-medium text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
          Como calculamos
        </summary>
        <div className="space-y-2 pb-3 text-[13px] text-quantum-fgMuted [overflow-wrap:anywhere]">
          <p>Estimativa após {hasDebt ? "as contas, parcelas e faturas" : "os fixos e faturas"} acima; não é a previsão de fechamento do mês. O valor por dia é uma referência, não um limite seguro.</p>
          {reserved > 0 && (
            <p>Fora da conta: {formatBRL(reserved as Centavos)} em poupança e investimentos.</p>
          )}
          {power.pendingCommitments.length > 0 && (
            <ul aria-label={hasDebt ? "Contas e parcelas que entraram no cálculo" : "Despesas fixas que entraram no cálculo"} className="divide-y divide-quantum-border">
              {power.pendingCommitments.map(item => (
                <li key={item.id} className="flex flex-wrap justify-between gap-x-3 gap-y-1 py-2">
                  <span className="min-w-0">{item.label}</span>
                  <span className="tabular-nums">{formatBRL(item.amountCents)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>
      {onOpenForecast && (
        <button type="button" onClick={onOpenForecast}
          className="mt-auto flex min-h-11 w-full items-center justify-between gap-2 rounded border-t border-quantum-border py-2 text-left text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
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
  const content = <><span className="block text-xs">{label}</span>{' '}
    <span className={`tabular-nums font-semibold ${deduction ? 'text-[var(--q-badge-danger-fg)]' : 'text-quantum-fg'}`}>{amount}</span></>;
  const style = 'min-w-0 text-[13px] text-quantum-fgMuted [overflow-wrap:anywhere]';
  if (!onOpenSource) return <span className={style}>{content}</span>;
  return <button type="button" aria-label={`${label} ${amount} · conferir em ${destination}`}
    className={`${style} min-h-11 rounded text-left hover:text-quantum-accent focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent`}
    onClick={() => onOpenSource(page)}>
    {content}
  </button>;
}
