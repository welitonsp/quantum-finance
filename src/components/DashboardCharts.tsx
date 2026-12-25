import { useState } from 'react';
import {
  LineChart, Line, PieChart, Pie, Cell, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer,
} from 'recharts';
import { TrendingUp, Wallet } from 'lucide-react';
import { formatCompactCurrency, formatCurrency } from '../utils/formatters';
import { ChartCard, EmptyState } from '../shared/components/ui';
import type { TimelineDataPoint, CategoryChartPoint } from '../hooks/useFinancialData';

interface Props {
  timelineData: TimelineDataPoint[];
  categoryData: CategoryChartPoint[];
  /** Despesas somadas por grupo. Com ele, o gráfico abre por grupo e pode trocar para categoria. */
  groupData?: CategoryChartPoint[] | undefined;
}

type CategoryView = 'grupos' | 'categorias';

const incomeColor = 'var(--q-badge-success-fg)';
const expenseColor = 'var(--q-badge-danger-fg)';
const categoryColors = [incomeColor, expenseColor, '#7c3aed', '#b45309', '#2563eb', '#0e7490'];
const tooltipStyle = {
  background: 'var(--q-card)',
  border: '1px solid var(--q-border)',
  borderRadius: 12,
  color: 'var(--q-fg)',
};
const disclosureClass = 'cursor-pointer rounded-lg px-2 py-2.5 text-sm font-semibold text-quantum-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent';
const formatTooltip = (value: unknown) => typeof value === 'number' ? formatCurrency(value) : '—';

function formatPeriodDay(value: string, withYear = false): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}${withYear ? `/${match[1]}` : ''}` : value;
}

function TimelineDetails({ data }: { data: TimelineDataPoint[] }) {
  return (
    <details className="mt-3 border-t border-quantum-border pt-1">
      <summary className={disclosureClass}>Ver valores por dia</summary>
      <table className="w-full table-fixed text-left text-xs leading-5 tabular-nums text-quantum-fg sm:text-sm">
        <caption className="sr-only">Receitas e despesas por dia</caption>
        <thead className="text-quantum-fgMuted">
          <tr><th scope="col" className="py-2">Data</th><th scope="col" className="py-2 text-right">Receitas</th><th scope="col" className="py-2 text-right">Despesas</th></tr>
        </thead>
        <tbody className="[overflow-wrap:anywhere]">
          {data.map(({ date, income, expense }) => (
            <tr key={date} className="border-t border-quantum-border">
              <th scope="row" className="py-2 font-medium">{formatPeriodDay(date, true)}</th>
              <td className="py-2 pl-1 text-right">{formatCurrency(income)}</td>
              <td className="py-2 pl-1 text-right">{formatCurrency(expense)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

function CategoryDetails({ data, byGroup = false }: { data: Array<CategoryChartPoint & { color: string }>; byGroup?: boolean }) {
  const label = byGroup ? 'Valores por grupo' : 'Valores por categoria';
  return (
    <details open className="mt-3 border-t border-quantum-border pt-1">
      <summary className={disclosureClass}>{label}</summary>
      <ul aria-label={label} className="max-h-44 divide-y divide-quantum-border overflow-y-auto text-sm">
        {data.map(({ name, value, color }) => (
          <li key={name} className="flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 py-2">
            <span className="inline-flex min-w-0 items-center gap-2 text-quantum-fg [overflow-wrap:anywhere]">
              <span aria-hidden="true" className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
              {name}
            </span>
            <span className="font-semibold tabular-nums text-quantum-fg">{formatCurrency(value)}</span>
          </li>
        ))}
      </ul>
    </details>
  );
}

export default function DashboardCharts({ timelineData, categoryData, groupData }: Props) {
  const [view, setView] = useState<CategoryView>('grupos');
  const byGroup = view === 'grupos' && groupData !== undefined;
  const pieData = byGroup ? groupData : categoryData;
  const hasTimeline = timelineData.length > 0;
  const hasCategories = pieData.length > 0;

  if (!hasTimeline && !hasCategories) {
    return (
      <div className="rounded-xl border border-quantum-border bg-quantum-card">
        <EmptyState icon={Wallet} title="Nenhuma transação no período selecionado." description="Ajuste o filtro ou adicione transações." />
      </div>
    );
  }

  const categories = pieData.map((point, index) => ({
    ...point, color: point.color ?? categoryColors[index % categoryColors.length]!,
  }));

  return (
    <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
      <ChartCard
        title="Evolução do período"
        subtitle="Receitas e despesas por dia"
        icon={TrendingUp}
        summary={hasTimeline ? 'Receitas em linha contínua e despesas em linha tracejada. Consulte os valores por dia após o gráfico.' : 'Sem valores no período.'}
        details={hasTimeline && <TimelineDetails data={timelineData} />}
        className="min-w-0 !p-3 sm:!p-5"
      >
        {hasTimeline ? (
          <>
            <div className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs font-medium text-quantum-fg">
              <span className="inline-flex items-center gap-2"><span className="w-4 border-t-2" style={{ borderColor: incomeColor }} />Receitas</span>
              <span className="inline-flex items-center gap-2"><span className="w-4 border-t-2 border-dashed" style={{ borderColor: expenseColor }} />Despesas</span>
            </div>
            <ResponsiveContainer width="100%" height={248} minWidth={1}>
              <LineChart data={timelineData} margin={{ top: 8, right: 12, bottom: 0, left: 0 }} accessibilityLayer={false}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--q-border)" vertical={false} />
                <XAxis dataKey="date" tick={{ fill: 'var(--q-fg-muted)', fontSize: 11 }} tickFormatter={value => formatPeriodDay(value)} minTickGap={18} tickLine={false} />
                <YAxis tick={{ fill: 'var(--q-fg-muted)', fontSize: 11 }} tickFormatter={formatCompactCurrency} width={72} tickLine={false} axisLine={false} />
                <Tooltip contentStyle={tooltipStyle} labelFormatter={value => formatPeriodDay(String(value), true)} formatter={formatTooltip} />
                <Line type="monotone" dataKey="income" name="Receitas" stroke={incomeColor} strokeWidth={2.5} dot={timelineData.length === 1} activeDot={{ r: 4 }} isAnimationActive={false} />
                <Line type="monotone" dataKey="expense" name="Despesas" stroke={expenseColor} strokeWidth={2.5} strokeDasharray="5 3" dot={timelineData.length === 1} activeDot={{ r: 4 }} isAnimationActive={false} />
              </LineChart>
            </ResponsiveContainer>
          </>
        ) : <EmptyState title="Sem dados de evolução neste período." />}
      </ChartCard>

      <ChartCard
        title={byGroup ? 'Despesas por grupo' : 'Despesas por categoria'}
        subtitle="Distribuição no período selecionado, sem pagamento de cartão"
        icon={Wallet}
        summary={hasCategories
          ? `Distribuição das despesas. Consulte os valores por ${byGroup ? 'grupo' : 'categoria'} após o gráfico.`
          : 'Sem despesas no período.'}
        details={hasCategories && <CategoryDetails data={categories} byGroup={byGroup} />}
        className="min-w-0 !p-3 sm:!p-5"
      >
        {groupData !== undefined && (
          <div role="group" aria-label="Ver despesas por" className="mb-2 inline-flex rounded-lg border border-quantum-border p-0.5 text-xs font-semibold">
            {(['grupos', 'categorias'] as const).map(option => (
              <button
                key={option}
                type="button"
                aria-pressed={view === option}
                onClick={() => setView(option)}
                className={`min-h-[36px] rounded-md px-3 transition-colors ${view === option ? 'bg-quantum-bgSecondary text-quantum-fg' : 'text-quantum-fgMuted hover:text-quantum-fg'}`}
              >
                {option === 'grupos' ? 'Grupos' : 'Categorias'}
              </button>
            ))}
          </div>
        )}
        {hasCategories ? (
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <PieChart accessibilityLayer={false}>
              <Pie data={categories} dataKey="value" nameKey="name" innerRadius="47%" outerRadius="78%" paddingAngle={2} isAnimationActive={false}>
                {categories.map(({ name, color }) => <Cell key={name} fill={color} stroke="var(--q-card)" strokeWidth={2} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} formatter={formatTooltip} />
            </PieChart>
          </ResponsiveContainer>
        ) : <EmptyState title="Sem despesas no período selecionado." />}
      </ChartCard>
    </div>
  );
}
