import { motion } from 'framer-motion';
import { BarChart2, CalendarClock, TrendingDown, TrendingUp } from 'lucide-react';
import type { WeekBucket, FutureEvent } from '../hooks/useWeeklyCashflow';
import { formatBRL } from '../shared/types/money';

interface Props {
  weeks:        WeekBucket[];
  futureEvents: FutureEvent[];
  historyNotice: string | undefined;
  recurringNotice: string | undefined;
}

// ─── SVG bar chart ────────────────────────────────────────────────────────────

function CashflowBars({ weeks }: { weeks: WeekBucket[] }) {
  const W = 560, H = 120, PAD_X = 0, PAD_Y = 8, LABEL_H = 18;
  const chartH = H - LABEL_H - PAD_Y;

  const allValues = weeks.flatMap(w => [w.incomeCents, w.expenseCents]);
  const maxVal    = Math.max(...allValues, 1);

  const barW     = (W - PAD_X * 2) / weeks.length;
  const gap      = barW * 0.15;
  const singleW  = (barW - gap * 3) / 2;

  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="w-full overflow-visible"
      aria-label="Fluxo de caixa semanal"
    >
      {weeks.map((w, i) => {
        const bx      = PAD_X + i * barW + gap;
        const incH    = Math.max(2, (w.incomeCents  / maxVal) * chartH);
        const expH    = Math.max(2, (w.expenseCents / maxVal) * chartH);
        const incY    = PAD_Y + chartH - incH;
        const expY    = PAD_Y + chartH - expH;
        const opacity = w.isForecast ? 0.45 : 1;

        return (
          <g key={i} opacity={opacity}>
            {/* Income bar */}
            <rect
              x={bx}
              y={incY}
              width={singleW}
              height={incH}
              rx={3}
              fill={w.isForecast ? '#2F7A5566' : '#2F7A55'}
              stroke={w.isForecast ? '#2F7A55' : 'none'}
              strokeWidth={w.isForecast ? 1 : 0}
              strokeDasharray={w.isForecast ? '3 2' : 'none'}
            />
            {/* Expense bar */}
            <rect
              x={bx + singleW + gap}
              y={expY}
              width={singleW}
              height={expH}
              rx={3}
              fill={w.isForecast ? '#B5534A66' : '#B5534A'}
              stroke={w.isForecast ? '#B5534A' : 'none'}
              strokeWidth={w.isForecast ? 1 : 0}
              strokeDasharray={w.isForecast ? '3 2' : 'none'}
            />
            {/* Label */}
            <text
              x={bx + singleW}
              y={H - 2}
              textAnchor="middle"
              fontSize={w.isForecast ? 8 : 9}
              fill={w.isForecast ? '#4A6080' : '#8899AA'}
              fontFamily="monospace"
            >
              {w.isForecast ? `${w.label}*` : w.label}
            </text>
          </g>
        );
      })}

      {/* Divider between real and forecast */}
      {(() => {
        const firstForecast = weeks.findIndex(w => w.isForecast);
        if (firstForecast < 0) return null;
        const divX = PAD_X + firstForecast * barW;
        return (
          <line
            x1={divX} y1={PAD_Y}
            x2={divX} y2={PAD_Y + chartH + 2}
            stroke="#2A3A54"
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        );
      })()}
    </svg>
  );
}

// ─── Future events list ───────────────────────────────────────────────────────

function formatEventDate(iso: string): string {
  const [, m, d] = iso.split('-');
  return `${d}/${m}`;
}

function EventsCallout({ events }: { events: FutureEvent[] }) {
  const expenseEvents = events.filter(e => e.amountCents < 0);
  if (!expenseEvents.length) return null;

  const visibleEvents = expenseEvents.slice(0, 5);
  const shownTotal = visibleEvents.reduce((sum, event) => sum - event.amountCents, 0);
  const remaining = expenseEvents.length - visibleEvents.length;

  return (
    <section aria-label="Próximos vencimentos cadastrados" className="bg-quantum-bgSecondary/60 border border-quantum-border rounded-2xl p-4 mt-4">
      <div className="flex items-center gap-2 mb-3">
        <CalendarClock className="w-4 h-4 text-amber-400" aria-hidden="true" />
        <h4 className="text-xs font-semibold text-quantum-fg">Próximos vencimentos cadastrados</h4>
      </div>
      <ul className="flex flex-col gap-1.5">
        {visibleEvents.map((ev, i) => (
          <li key={i} className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 min-w-0">
              <time dateTime={ev.date} className="text-[11px] font-mono text-quantum-fgMuted shrink-0">{formatEventDate(ev.date)}</time>
              <span className="text-[11px] text-quantum-fg truncate">{ev.description}</span>
            </div>
            <span className="text-[11px] font-semibold font-mono text-red-400 shrink-0">{formatBRL(ev.amountCents)}</span>
          </li>
        ))}
      </ul>
      <p className="mt-3 text-[11px] text-quantum-fgMuted">
        Total dos itens exibidos: <span className="font-mono font-semibold text-quantum-fg">{formatBRL(shownTotal)}</span>
      </p>
      {remaining > 0 && (
        <p className="text-[11px] text-quantum-fgMuted mt-1">
          +{remaining} {remaining === 1 ? 'outro vencimento cadastrado' : 'outros vencimentos cadastrados'}
        </p>
      )}
    </section>
  );
}

// ─── Main widget ──────────────────────────────────────────────────────────────

export default function WeeklyCashflowWidget({ weeks, futureEvents, historyNotice, recurringNotice }: Props) {
  const realWeeks = historyNotice ? [] : weeks.filter(w => !w.isForecast);
  const forecastWeeks = historyNotice || recurringNotice ? [] : weeks.filter(w => w.isForecast);
  const visibleWeeks = [...realWeeks, ...forecastWeeks];

  const totalIncomeForecast  = forecastWeeks.reduce((s, w) => s + w.incomeCents,  0);
  const totalExpenseForecast = forecastWeeks.reduce((s, w) => s + w.expenseCents, 0);
  // A média histórica pode produzir frações de centavo. Arredonde só no valor exibido.
  const netForecast = Math.round(totalIncomeForecast - totalExpenseForecast);
  // O último período observado é a semana em andamento, ainda não comparável.
  const lastClosedWeek = realWeeks[realWeeks.length - 2];
  const previousClosedWeek = realWeeks[realWeeks.length - 3];
  const weekDelta = lastClosedWeek && previousClosedWeek
    ? lastClosedWeek.expenseCents - previousClosedWeek.expenseCents
    : 0;
  return (
    <motion.section aria-label="Fluxo de Caixa Semanal"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="bg-quantum-card border border-quantum-border rounded-3xl p-6 shadow-lg"
    >
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-quantum-bgSecondary flex items-center justify-center border border-quantum-border">
            <BarChart2 className="w-5 h-5 text-quantum-fgMuted" />
          </div>
          <div>
            <h3 className="text-base font-semibold text-quantum-fg">Fluxo de Caixa Semanal</h3>
            <p className="text-[11px] text-quantum-fgMuted">{forecastWeeks.length ? 'Últimas 4 semanas · estimativa para as próximas 2' : 'Entradas e saídas por semana'}</p>
          </div>
        </div>

        {/* Forecast net */}
        {forecastWeeks.length > 0 && (
          <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl border border-quantum-border bg-quantum-bgSecondary/60">
            {netForecast >= 0
              ? <TrendingUp className="w-3.5 h-3.5 text-emerald-400" />
              : <TrendingDown className="w-3.5 h-3.5 text-red-400" />}
            <span className={`text-xs font-semibold font-mono ${netForecast >= 0 ? 'text-emerald-400' : 'text-red-400'}`}>
              {netForecast > 0 ? '+' : ''}{formatBRL(netForecast || 0)}
            </span>
            <span className="text-[11px] text-quantum-fgMuted">Resultado estimado em 2 semanas</span>
          </div>
        )}
      </div>

      {historyNotice && <p role="status" className="text-xs text-quantum-fgMuted mb-3">{historyNotice}</p>}
      {recurringNotice && <p role="status" className="text-xs text-quantum-fgMuted mb-3">{recurringNotice}</p>}

      {visibleWeeks.length > 0 && (
        <>
          {/* Legend */}
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2 mb-3">
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm bg-emerald-500" />
              <span className="text-[11px] text-quantum-fgMuted">Entradas</span>
            </div>
            <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm bg-red-500" />
              <span className="text-[11px] text-quantum-fgMuted">Saídas</span>
            </div>
            {forecastWeeks.length > 0 && <div className="flex items-center gap-1.5">
              <div className="w-3 h-3 rounded-sm bg-quantum-bgSecondary border border-dashed border-quantum-fgMuted opacity-60" />
              <span className="text-[11px] text-quantum-fgMuted">Estimativa*</span>
            </div>}
            {lastClosedWeek && previousClosedWeek && weekDelta !== 0 && (
              <span className={`ml-auto text-[11px] font-mono ${weekDelta > 0 ? 'text-red-400' : 'text-emerald-400'}`}>
                Gastos: {lastClosedWeek.label} a {formatEventDate(lastClosedWeek.endDate)} vs. {previousClosedWeek.label} a {formatEventDate(previousClosedWeek.endDate)} · {weekDelta > 0 ? '+' : ''}{formatBRL(weekDelta)}
              </span>
            )}
          </div>

          {/* Bar chart */}
          <div className="px-1">
            <CashflowBars weeks={visibleWeeks} />
          </div>
        </>
      )}

      {/* A agenda de recorrências independe do histórico de transações. */}
      {!recurringNotice && <EventsCallout events={futureEvents} />}
    </motion.section>
  );
}
