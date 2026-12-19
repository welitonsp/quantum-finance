// src/features/transactions/cards/CardCharts.tsx
// Gráficos da tela do cartão: fatura por categoria, evolução das faturas,
// fatura x valor pago e parcelas futuras. O limite usado já aparece no cartão.
// Só leitura; os números vêm de cardCharts.ts (mesmas faturas da lista).
import { Bar, BarChart, CartesianGrid, Cell, Legend, Line, LineChart, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, CalendarClock, PieChart as PieIcon, TrendingUp } from 'lucide-react';
import { ChartCard } from '../../../shared/components/ui/ChartCard';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCompactCurrency, formatCurrency } from '../../../utils/formatters';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { futureCommitments, invoiceByCategory, invoiceHistory } from '../../../lib/cardCharts';

const COLORS = ['#2563eb', '#7c3aed', '#0e7490', '#b45309', '#db2777', '#64748b'];
const chargesColor = 'var(--q-badge-danger-fg)';
const paidColor = 'var(--q-badge-success-fg)';
const tooltipStyle = { background: 'var(--q-card)', border: '1px solid var(--q-border)', borderRadius: 12, color: 'var(--q-fg)' };
const money = (value: unknown) => (typeof value === 'number' ? formatCurrency(value) : '—');
const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const axisTick = { fill: 'var(--q-fg-muted)', fontSize: 11 };

function Empty({ text }: { text: string }) {
  return <p className="py-8 text-center text-xs text-quantum-fgMuted">{text}</p>;
}

function ValuesTable({ caption, head, rows }: { caption: string; head: string[]; rows: string[][] }) {
  return (
    <details className="mt-3 border-t border-quantum-border pt-1">
      <summary className="cursor-pointer rounded-lg px-2 py-2.5 text-xs font-semibold text-quantum-fg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent">
        Ver valores
      </summary>
      <table className="w-full text-left text-xs tabular-nums text-quantum-fg">
        <caption className="sr-only">{caption}</caption>
        <thead className="text-quantum-fgMuted">
          <tr>{head.map((h, i) => <th key={h} scope="col" className={`py-1.5 ${i > 0 ? 'text-right' : ''}`}>{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.map(r => (
            <tr key={r[0]}>{r.map((c, i) => <td key={i} className={`py-1 ${i > 0 ? 'text-right font-mono' : ''}`}>{c}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </details>
  );
}

interface Props {
  invoices: readonly CardStatementInvoice[];
  selected: CardStatementInvoice;
  title: string;
  /** Fatura atual (YYYY-MM): o histórico vai até ela, 12 meses de calendário. */
  currentCompetencia: string;
}

export default function CardCharts({ invoices, selected, title, currentCompetencia }: Props) {
  const slices = invoiceByCategory(selected);
  const history = invoiceHistory(invoices, currentCompetencia);
  const future = futureCommitments(invoices);
  const historyData = history.map(p => ({
    label: p.label, compras: fromCentavos(p.chargesCents), pago: fromCentavos(p.paymentsCents),
  }));
  // Ter compras lançadas é o que conta; o total pode ser zero ou negativo com estornos.
  const hasPurchaseHistory = history.some(p => p.purchaseCount > 0);
  const hasHistory = hasPurchaseHistory || history.some(p => p.paymentsCents > 0);

  return (
    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
      <ChartCard
        title="Fatura por categoria"
        subtitle={title}
        icon={PieIcon}
        summary={slices.length > 0 ? slices.map(s => `${s.category} ${brl(s.cents)}`).join('; ') : 'Sem compras nesta fatura.'}
        details={slices.length > 0 && (
          <ValuesTable caption="Compras da fatura por categoria" head={['Categoria', 'Valor']} rows={slices.map(s => [s.category, brl(s.cents)])} />
        )}
      >
        {slices.length === 0 ? <Empty text="Sem compras nesta fatura." /> : (
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <PieChart>
              <Pie data={slices.map(s => ({ name: s.category, value: fromCentavos(s.cents) }))} dataKey="value" nameKey="name" innerRadius={50} outerRadius={85} paddingAngle={2} isAnimationActive={false}>
                {slices.map((s, i) => <Cell key={s.category} fill={COLORS[i % COLORS.length] ?? '#64748b'} stroke="var(--q-card)" strokeWidth={2} />)}
              </Pie>
              <Tooltip contentStyle={tooltipStyle} formatter={money} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
            </PieChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <ChartCard
        title="Evolução das faturas"
        subtitle="Compras de cada fatura, últimos 12 meses"
        icon={TrendingUp}
        summary={hasPurchaseHistory ? history.map(p => `${p.label} ${brl(p.chargesCents)}`).join('; ') : 'Sem compras lançadas nas faturas.'}
        details={hasPurchaseHistory && (
          <ValuesTable caption="Compras por fatura" head={['Fatura', 'Compras']} rows={history.map(p => [p.label, brl(p.chargesCents)])} />
        )}
      >
        {!hasPurchaseHistory ? <Empty text="Sem compras lançadas nas faturas." /> : (
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <LineChart data={historyData} margin={{ left: 4, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--q-border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis tick={axisTick} tickFormatter={v => formatCompactCurrency(Number(v))} width={56} />
              <Tooltip contentStyle={tooltipStyle} formatter={money} />
              <Line type="monotone" dataKey="compras" name="Compras" stroke={chargesColor} strokeWidth={2.5} dot isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <ChartCard
        title="Fatura x valor pago"
        subtitle="Compras e pagamentos ligados a cada fatura"
        icon={BarChart3}
        summary={hasHistory ? history.map(p => `${p.label}: compras ${brl(p.chargesCents)}, pago ${brl(p.paymentsCents)}`).join('; ') : 'Sem faturas com valores.'}
        details={hasHistory && (
          <ValuesTable caption="Compras e pagamentos por fatura" head={['Fatura', 'Compras', 'Pago']} rows={history.map(p => [p.label, brl(p.chargesCents), brl(p.paymentsCents)])} />
        )}
      >
        {!hasHistory ? <Empty text="Sem faturas com valores." /> : (
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <BarChart data={historyData} margin={{ left: 4, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--q-border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis tick={axisTick} tickFormatter={v => formatCompactCurrency(Number(v))} width={56} />
              <Tooltip contentStyle={tooltipStyle} formatter={money} />
              <Legend wrapperStyle={{ fontSize: 11 }} />
              <Bar dataKey="compras" name="Compras" fill={chargesColor} radius={[4, 4, 0, 0]} isAnimationActive={false} />
              <Bar dataKey="pago" name="Pago" fill={paidColor} radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>

      <ChartCard
        title="Parcelas futuras"
        subtitle="Quanto já está comprometido nas próximas faturas"
        icon={CalendarClock}
        summary={future.length > 0 ? future.map(p => `${p.label} ${brl(p.cents)}`).join('; ') : 'Nenhuma parcela futura.'}
        details={future.length > 0 && (
          <ValuesTable caption="Parcelas por fatura futura" head={['Fatura', 'Valor']} rows={future.map(p => [p.label, brl(p.cents)])} />
        )}
      >
        {future.length === 0 ? <Empty text="Nenhuma parcela futura." /> : (
          <ResponsiveContainer width="100%" height={220} minWidth={1}>
            <BarChart data={future.map(p => ({ label: p.label, valor: fromCentavos(p.cents) }))} margin={{ left: 4, right: 8 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--q-border)" vertical={false} />
              <XAxis dataKey="label" tick={axisTick} />
              <YAxis tick={axisTick} tickFormatter={v => formatCompactCurrency(Number(v))} width={56} />
              <Tooltip contentStyle={tooltipStyle} formatter={money} />
              <Bar dataKey="valor" name="Comprometido" fill="#7c3aed" radius={[4, 4, 0, 0]} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        )}
      </ChartCard>
    </div>
  );
}
