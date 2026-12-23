import { useState, type PointerEvent } from 'react';
import { formatBRL, type Centavos } from '../../shared/types/money';
import type { SpendingPace } from '../../lib/spendingPace';

interface Props {
  pace: SpendingPace;
  month: number;
  onOpenDetails: () => void;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'] as const;
const DAYS = 31;
const x = (day: number) => ((day - 1) / (DAYS - 1)) * 100;

/** Quanto já saiu no mês, dia a dia, contra o mês anterior. Só dado realizado. */
export function SpendingPaceCard({ pace, month, onOpenDetails }: Props) {
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const name = MONTHS[month - 1]!;
  const previousName = MONTHS[(month + 10) % 12]!;
  const top = Math.max(pace.totalCents, pace.previous[pace.previous.length - 1]!, 1);
  const y = (cents: number) => 96 - (cents / top) * 90;
  const line = (values: readonly Centavos[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1)} ${y(v)}`).join('');
  const day = hoverDay ?? pace.throughDay;
  const difference = pace.differenceCents;
  const comparison = difference === null ? null
    : difference === 0 ? 'O mesmo que'
      : `${formatBRL(Math.abs(difference) as Centavos)} a ${difference < 0 ? 'menos' : 'mais'} que`;

  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    setHoverDay(Math.min(DAYS, Math.max(1, Math.round(((event.clientX - box.left) / box.width) * (DAYS - 1)) + 1)));
  };
  const valueAt = (values: readonly Centavos[]) => values[day - 1];

  return (
    <section aria-label={`Gastos de ${name}`} className="flex h-full min-w-0 flex-col rounded-xl border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-quantum-fg">Gastos de {name}</h2>
        <button type="button" onClick={onOpenDetails} className="-my-3 min-h-11 shrink-0 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
          Ver relatórios
        </button>
      </div>
      <p className="mt-2 text-[28px] font-semibold leading-8 tabular-nums text-quantum-fg [overflow-wrap:anywhere]">{formatBRL(pace.totalCents)}</p>
      <p className="mt-1 text-[13px] text-quantum-fgMuted">
        {comparison
          ? <><span className="font-medium text-quantum-fg">{comparison}</span> {pace.isCurrentMonth ? `em ${previousName} até o dia ${pace.throughDay}` : `em ${previousName}`}</>
          : `Sem gastos em ${previousName} para comparar`}
      </p>

      <div className="mt-4 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-quantum-fgMuted">
        {hoverDay !== null && <span className="font-medium text-quantum-fg">Dia {hoverDay}</span>}
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-0.5 w-4 rounded bg-quantum-accent" />
          {name}{hoverDay !== null && ` ${valueAt(pace.current) === undefined ? '—' : formatBRL(valueAt(pace.current)!)}`}
        </span>
        {pace.previousSameDayCents !== null && (
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="w-4 border-t-2 border-dashed border-quantum-fgMuted" />
            {previousName}{hoverDay !== null && ` ${valueAt(pace.previous) === undefined ? '—' : formatBRL(valueAt(pace.previous)!)}`}
          </span>
        )}
      </div>

      <div
        aria-hidden="true"
        className="relative mt-2 min-h-32 flex-1 touch-pan-y sm:min-h-40"
        onPointerMove={scrub} onPointerDown={scrub}
        onPointerLeave={() => setHoverDay(null)} onPointerCancel={() => setHoverDay(null)}
      >
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d="M0 96H100" vectorEffect="non-scaling-stroke" className="stroke-quantum-border" strokeWidth="1" />
          {pace.previousSameDayCents !== null && (
            <path d={line(pace.previous)} fill="none" vectorEffect="non-scaling-stroke" className="stroke-quantum-fgMuted" strokeWidth="2" strokeDasharray="4 4" strokeLinejoin="round" />
          )}
          <path d={`${line(pace.current)}L${x(pace.throughDay)} 96L0 96Z`} className="fill-quantum-accent/10" />
          <path d={line(pace.current)} fill="none" vectorEffect="non-scaling-stroke" className="stroke-quantum-accent" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {hoverDay !== null && <path d={`M${x(day)} 0V96`} vectorEffect="non-scaling-stroke" className="stroke-quantum-fgMuted" strokeWidth="1" />}
        </svg>
        {valueAt(pace.current) !== undefined && (
          <i className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-quantum-accent ring-2 ring-quantum-card"
            style={{ left: `${x(day)}%`, top: `${y(valueAt(pace.current)!)}%` }} />
        )}
      </div>
      <div aria-hidden="true" className="mt-1 flex justify-between text-xs tabular-nums text-quantum-fgMuted">
        <span>1</span><span>11</span><span>21</span><span>31</span>
      </div>
      <table className="sr-only">
        <caption>Gasto acumulado por dia</caption>
        <thead><tr><th scope="col">Dia</th><th scope="col">{name}</th><th scope="col">{previousName}</th></tr></thead>
        <tbody>
          {[7, 14, 21, 28].filter(d => d <= pace.throughDay).map(d => (
            <tr key={d}><th scope="row">{d}</th><td>{formatBRL(pace.current[d - 1]!)}</td><td>{formatBRL(pace.previous[d - 1]!)}</td></tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
