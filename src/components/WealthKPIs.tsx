import CountUp from 'react-countup';
import { formatCurrency } from '../utils/formatters';
import type { DashboardKPIs } from '../hooks/useFinancialData';

interface Props {
  kpis:    DashboardKPIs;
  loading: boolean;
}

export default function WealthKPIs({ kpis, loading }: Props) {
  if (loading) {
    return (
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        {[0, 1, 2].map(i => (
          <div key={i} className="h-10 animate-pulse rounded-xl bg-quantum-bgSecondary" />
        ))}
      </div>
    );
  }

  const items = [
    { label: 'Movimento líquido acumulado', value: kpis.totalBalance, colorClass: 'text-quantum-fg'  },
    { label: 'Receitas',    value: kpis.totalIncome,  colorClass: 'text-emerald-400' },
    { label: 'Despesas',    value: kpis.totalExpense, colorClass: 'text-red-400'     },
  ] as const;

  return (
    <dl className="grid grid-cols-1 rounded-xl border border-quantum-border bg-quantum-card px-4 py-1 sm:grid-cols-3 sm:gap-4 sm:py-4">
      {items.map(item => (
        <div key={item.label} className="flex flex-wrap items-baseline justify-between gap-x-3 border-t border-quantum-border py-2.5 first:border-t-0 sm:block sm:border-t-0 sm:py-0">
          <dt className="text-xs font-semibold text-quantum-fgMuted">{item.label}</dt>
          <dd className={`font-mono text-base font-semibold sm:mt-1 sm:text-xl ${item.colorClass}`}>
            <CountUp end={item.value} duration={1.2} formattingFn={formatCurrency} />
          </dd>
        </div>
      ))}
    </dl>
  );
}
