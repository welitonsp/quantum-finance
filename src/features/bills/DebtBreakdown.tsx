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

const Swatch = ({ group }: { group: DebtGroup }) => (
  <i aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ background: GROUP_COLOR[group] }} />
);

/** Barra dividida por tipo. `maxCents` põe os meses na mesma escala; `groups` troca o total pelo que falta pagar. */
export function DebtBar({ month, maxCents, groups = month.groupCents, className = 'h-2.5' }: {
  month: MonthDebt; maxCents?: number; groups?: MonthDebt['groupCents']; className?: string;
}) {
  const width = maxCents ? (month.totalCents / Math.max(1, maxCents)) * 100 : 100;
  return (
    <span aria-hidden="true" className={`flex w-full ${className}`}>
      <span className="flex h-full gap-0.5 overflow-hidden rounded" style={{ width: `${width}%` }}>
        {DEBT_GROUPS.filter(g => groups[g] > 0).map(g => (
          <span key={g} className="h-full min-w-0.5 basis-0" style={{ flexGrow: groups[g], background: GROUP_COLOR[g] }} />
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
            <Swatch group={g} />
            {GROUP_LABEL[g]}
          </dt>
          <dd className="mt-0.5 text-[15px] font-semibold tabular-nums text-quantum-fg">{formatBRL(month.groupCents[g])}</dd>
        </div>
      ))}
    </dl>
  );
}

/** O que falta pagar em duas partes: contas certas (por tipo) e previsão pelo extrato. */
export function OpenDebtSplit({ month }: { month: MonthDebt }) {
  const open = month.openGroupCents;
  const certain = DEBT_GROUPS.filter(g => g !== 'prevista' && open[g] > 0);
  const parts = [
    { label: 'Contas certas', cents: month.openCents - open.prevista, note: '' },
    { label: 'Previsão', cents: open.prevista, note: 'Estimativa pelo que se repete no extrato. O valor pode mudar.' },
  ].filter(p => p.cents > 0);
  return (
    <div className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,15rem),1fr))] gap-4">
      {parts.map(part => (
        <div key={part.label} role="group" aria-label={part.label} className="min-w-0">
          <p className="flex items-baseline justify-between gap-3 border-b border-quantum-border pb-2 text-[15px] font-semibold text-quantum-fg">
            {part.label}<span className="tabular-nums">{formatBRL(part.cents as MonthDebt['openCents'])}</span>
          </p>
          {part.note ? (
            <p className="flex items-baseline gap-1.5 pt-2 text-[13px] text-quantum-fgMuted"><Swatch group="prevista" />{part.note}</p>
          ) : (
            <ul className="space-y-1.5 pt-2 text-[13px] text-quantum-fgMuted">
              {certain.map(g => (
                <li key={g} className="flex items-baseline gap-1.5">
                  <Swatch group={g} /><span className="min-w-0 flex-1">{GROUP_LABEL[g]}</span>
                  <span className="tabular-nums text-quantum-fg">{formatBRL(open[g])}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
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
