import { formatBRL } from '../../shared/types/money';
import { DEBT_GROUPS, type DebtGroup, type MonthDebt } from './monthlyDebt';

export const MONTH_NAMES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthName = (month: string) => MONTH_NAMES[Number(month.slice(5, 7)) - 1] ?? month;

export const GROUP_LABEL: Record<DebtGroup, string> = {
  cartao: 'Cartões', divida: 'Financiamentos e dívidas', fixa: 'Contas cadastradas', prevista: 'Previstas pelo extrato',
};
const GROUP_COLOR: Record<DebtGroup, string> = {
  cartao: 'var(--q-chart-1)', divida: 'var(--q-chart-2)', fixa: 'var(--q-chart-3)', prevista: 'var(--q-chart-rest)',
};

/** Barra dividida por tipo. `maxCents` põe os meses na mesma escala. */
export function DebtBar({ month, maxCents, className = 'h-2.5' }: { month: MonthDebt; maxCents?: number; className?: string }) {
  const width = maxCents ? (month.totalCents / Math.max(1, maxCents)) * 100 : 100;
  return (
    <span aria-hidden="true" className={`flex w-full ${className}`}>
      <span className="flex h-full gap-0.5 overflow-hidden rounded" style={{ width: `${width}%` }}>
        {DEBT_GROUPS.filter(g => month.groupCents[g] > 0).map(g => (
          <span key={g} className="h-full min-w-0.5 basis-0" style={{ flexGrow: month.groupCents[g], background: GROUP_COLOR[g] }} />
        ))}
      </span>
    </span>
  );
}

export function DebtLegend({ month }: { month: MonthDebt }) {
  return (
    <dl className="grid grid-cols-[repeat(auto-fit,minmax(9.5rem,1fr))] gap-x-4 gap-y-3">
      {DEBT_GROUPS.filter(g => month.groupCents[g] > 0).map(g => (
        <div key={g} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-[13px] text-quantum-fgMuted">
            <i aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: GROUP_COLOR[g] }} />
            {GROUP_LABEL[g]}
          </dt>
          <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-quantum-fg">{formatBRL(month.groupCents[g])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "R$ 6.000,00 já certos e R$ 2.000,00 previstos pelo extrato." */
export function debtBasis(month: MonthDebt): string {
  const paid = month.paidCents > 0 ? `Já pagos ${formatBRL(month.paidCents)}, faltam ${formatBRL(month.openCents)}.` : '';
  if (month.estimatedCents === 0) return paid;
  const certain = month.totalCents - month.estimatedCents;
  const basis = certain > 0
    ? `${formatBRL(certain as MonthDebt['totalCents'])} já certos e ${formatBRL(month.estimatedCents)} previstos pelo que se repete no extrato.`
    : 'Valor previsto pelo que se repete no extrato.';
  return [paid, basis].filter(Boolean).join(' ');
}
