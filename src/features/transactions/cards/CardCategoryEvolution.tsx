// src/features/transactions/cards/CardCategoryEvolution.tsx
// Evolução por categoria (lote D): barras empilhadas das faturas de 6 ou 12
// meses, a fatura atual comparada com a média, e as parcelas já lançadas nas
// próximas faturas em barras listradas.
import { useId, useState } from 'react';
import { Bar, BarChart, CartesianGrid, Cell, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, TrendingDown, TrendingUp } from 'lucide-react';
import { ChartCard } from '../../../shared/components/ui/ChartCard';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCompactCurrency, formatCurrency } from '../../../utils/formatters';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { categoryEvolution, changePct } from '../../../lib/cardInsights';
import { categoryHex } from './categoryColors';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const money = (value: unknown) => (typeof value === 'number' ? formatCurrency(value) : '—');
const axisTick = { fill: 'var(--q-fg-muted)', fontSize: 11 };
const tooltipStyle = { background: 'var(--q-card)', border: '1px solid var(--q-border)', borderRadius: 12, color: 'var(--q-fg)' };

const PERIODS = [6, 12] as const;
type Period = typeof PERIODS[number];

interface Props {
  invoices: readonly CardStatementInvoice[];
  /** Fatura atual (YYYY-MM). */
  currentCompetencia: string;
}

function VersusAverage({ current, average, of }: { current: number; average: number; of: number }) {
  const diff = current - average;
  const pct = changePct(current, average);
  const up = diff > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  const base = `média ${of === 1 ? 'da fatura anterior' : `das ${of} anteriores`}`;
  if (diff === 0) return <span className="text-quantum-fgMuted">igual à {base}</span>;
  return (
    <span className={`inline-flex items-center gap-1 ${up ? 'text-rose-400' : 'text-emerald-400'}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {brl(Math.abs(diff))} {up ? 'acima' : 'abaixo'} da {base}{pct !== null ? ` (${up ? '+' : ''}${pct}%)` : ''}
    </span>
  );
}

export default function CardCategoryEvolution({ invoices, currentCompetencia }: Props) {
  const [period, setPeriod] = useState<Period>(6);
  const uid = useId().replace(/[^a-zA-Z0-9-]/g, '');
  const patternId = (i: number) => `parcela-futura-${uid}-${i}`;
  const evo = categoryEvolution(invoices, currentCompetencia, period);
  // Há dados quando alguma fatura do período tem lançamentos, mesmo que estornos zerem o total.
  const hasData = evo.months.length > 0;
  const hasFuture = evo.months.some(m => m.kind === 'futura' && Object.values(m.byCategory).some(v => v !== 0));
  const data = evo.months.map(m => ({
    label: m.label,
    kind: m.kind,
    // Valores à parte: uma categoria chamada "label" ou "kind" não apaga o mês nem a listra.
    values: Object.fromEntries(evo.categories.map(c => [c, fromCentavos(m.byCategory[c] ?? 0)])) as Record<string, number>,
  }));

  const summary = hasData
    ? evo.months.map(m => `${m.label}${m.kind === 'futura' ? ' (parcelas)' : ''}: ${brl(m.totalCents)}`).join('; ')
    : 'Sem compras lançadas nas faturas.';

  const periodButtons = (
    <div role="group" aria-label="Período" className="flex rounded-lg border border-quantum-border p-0.5">
      {PERIODS.map(p => (
        <button
          key={p}
          type="button"
          aria-pressed={period === p}
          onClick={() => setPeriod(p)}
          className={`min-h-9 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
            period === p ? 'bg-quantum-cardHover text-quantum-fg' : 'text-quantum-fgMuted hover:text-quantum-fg'
          }`}
        >
          {p} meses
        </button>
      ))}
    </div>
  );

  return (
    <ChartCard
      title="Evolução por categoria"
      subtitle="Para onde foi cada fatura, mês a mês"
      icon={BarChart3}
      actions={periodButtons}
      summary={summary}
      className="lg:col-span-2"
      details={hasData && (
        <details className="mt-3 border-t border-quantum-border pt-1">
          <summary className="cursor-pointer rounded-lg px-2 py-2.5 text-xs font-semibold text-quantum-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent">
            Ver valores
          </summary>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs tabular-nums text-quantum-fg">
              <caption className="sr-only">Faturas por categoria</caption>
              <thead className="text-quantum-fgMuted">
                <tr>
                  <th scope="col" className="py-1.5 pr-2">Fatura</th>
                  {evo.categories.map(c => <th key={c} scope="col" className="py-1.5 px-2 text-right">{c}</th>)}
                  <th scope="col" className="py-1.5 pl-2 text-right">Total</th>
                </tr>
              </thead>
              <tbody>
                {evo.months.map(m => (
                  <tr key={m.competencia}>
                    <td className="py-1 pr-2">{m.label}{m.kind === 'futura' ? ' (parcelas)' : m.kind === 'atual' ? ' (atual)' : ''}</td>
                    {evo.categories.map(c => <td key={c} className="py-1 px-2 text-right font-mono">{brl(m.byCategory[c] ?? 0)}</td>)}
                    <td className="py-1 pl-2 text-right font-mono font-semibold">{brl(m.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
    >
      {!hasData ? (
        <p className="py-8 text-center text-xs text-quantum-fgMuted">
          Sem compras lançadas nas faturas. Importe o PDF da fatura em Importar, escolhendo o cartão em "Onde lançar".
        </p>
      ) : (
        <div className="space-y-2">
          {evo.currentCents !== null && (
            <p className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5 text-xs">
              <span className="text-sm text-quantum-fg">Fatura atual <strong className="font-mono">{brl(evo.currentCents)}</strong></span>
              {evo.averageCents !== null && <VersusAverage current={evo.currentCents} average={evo.averageCents} of={evo.averageOf} />}
            </p>
          )}
          <ResponsiveContainer width="100%" height={260} minWidth={1}>
            <BarChart data={data} stackOffset="sign" margin={{ left: 4, right: 8, top: 8 }}>
              <defs>
                {evo.categories.map((c, i) => (
                  <pattern key={c} id={patternId(i)} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
                    <rect width="6" height="6" fill={categoryHex(c)} fillOpacity={0.25} />
                    <line x1="0" y1="0" x2="0" y2="6" stroke={categoryHex(c)} strokeWidth="3" />
                  </pattern>
                ))}
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--q-border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis tick={axisTick} tickFormatter={v => formatCompactCurrency(Number(v))} width={56} />
              <Tooltip contentStyle={tooltipStyle} formatter={money} cursor={{ fill: 'var(--q-card-hover)' }} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              {evo.averageCents !== null && (
                <ReferenceLine
                  y={fromCentavos(evo.averageCents)}
                  stroke="var(--q-fg-muted)"
                  strokeDasharray="4 4"
                  label={{ value: 'média', position: 'insideTopRight', fill: 'var(--q-fg-muted)', fontSize: 11 }}
                />
              )}
              {evo.categories.map((c, i) => (
                <Bar key={c} dataKey={(d: { values: Record<string, number> }) => d.values[c] ?? 0} name={c} stackId="fatura" fill={categoryHex(c)} isAnimationActive={false}>
                  {data.map(d => (
                    <Cell key={d.label} fill={d.kind === 'futura' ? `url(#${patternId(i)})` : categoryHex(c)} />
                  ))}
                </Bar>
              ))}
            </BarChart>
          </ResponsiveContainer>
          {hasFuture && (
            <p className="text-[11px] text-quantum-fgMuted">Barras listradas: parcelas já lançadas que vão cair nas próximas faturas.</p>
          )}
        </div>
      )}
    </ChartCard>
  );
}
