// Gasto acumulado dia a dia contra um período anterior: linha cheia, linha
// tracejada, leitura ao passar o dedo e tabela para leitor de tela.
// Usado em Hoje (mês) e em Cartões (fatura). Só desenha; os valores vêm prontos.
import { useState, type PointerEvent } from 'react';
import { formatBRL, type Centavos } from '../../types/money';
import { fromCentavos } from '../../schemas/financialSchemas';
import { formatCompactCurrency } from '../../../utils/formatters';

interface Props {
  /** Acumulado do período em foco; índice 0 = dia 1. */
  current: readonly Centavos[];
  currentName: string;
  /** Acumulado do período anterior; null sem base. */
  previous: readonly Centavos[] | null;
  previousName: string;
  /** Dias no eixo. */
  days: number;
  /** Nome de um dia (1 = primeiro). */
  dayLabel: (day: number) => string;
  axis: readonly string[];
  /** Linhas de valor em centavos, da menor para a maior; sem elas o gráfico fica sem escala. */
  ticks?: readonly number[];
}

export function PaceChart({ current, currentName, previous, previousName, days, dayLabel, axis, ticks = [] }: Props) {
  const [hoverDay, setHoverDay] = useState<number | null>(null);
  const through = current.length;
  const top = Math.max(ticks[ticks.length - 1] ?? 0, current[through - 1] ?? 0, previous?.[previous.length - 1] ?? 0, 1);
  const gutter = ticks.length > 0 ? 'ml-14' : '';
  const x = (day: number) => ((day - 1) / (days - 1)) * 100;
  const y = (cents: number) => 96 - (cents / top) * 90;
  const line = (values: readonly Centavos[]) => values.map((v, i) => `${i ? 'L' : 'M'}${x(i + 1)} ${y(v)}`).join('');
  const day = hoverDay ?? through;
  const reading = (values: readonly Centavos[]) => (hoverDay === null ? '' : ` ${values[day - 1] === undefined ? '—' : formatBRL(values[day - 1]!)}`);
  const scrub = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    setHoverDay(Math.min(days, Math.max(1, Math.round(((event.clientX - box.left) / box.width) * (days - 1)) + 1)));
  };

  return (
    <>
      <div className="mt-4 flex min-h-5 flex-wrap items-center gap-x-4 gap-y-1 text-xs tabular-nums text-quantum-fgMuted">
        {hoverDay !== null && <span className="font-medium text-quantum-fg">{dayLabel(hoverDay)}</span>}
        <span className="inline-flex items-center gap-1.5">
          <i aria-hidden="true" className="h-0.5 w-4 rounded bg-quantum-accent" />
          {currentName}{reading(current)}
        </span>
        {previous && (
          <span className="inline-flex items-center gap-1.5">
            <i aria-hidden="true" className="w-4 border-t-2 border-dashed border-quantum-fgMuted" />
            {previousName}{reading(previous)}
          </span>
        )}
      </div>
      <div
        aria-hidden="true"
        className={`relative mt-2 min-h-32 flex-1 touch-pan-y sm:min-h-40 ${gutter}`}
        onPointerMove={scrub} onPointerDown={scrub}
        onPointerLeave={() => setHoverDay(null)} onPointerCancel={() => setHoverDay(null)}
      >
        {ticks.map(t => (
          <span key={t} className="absolute -left-14 w-12 -translate-y-1/2 whitespace-nowrap text-right text-[11px] leading-none tabular-nums text-quantum-fgMuted" style={{ top: `${y(t)}%` }}>
            {formatCompactCurrency(fromCentavos(t))}
          </span>
        ))}
        <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="absolute inset-0 h-full w-full overflow-visible">
          <path d="M0 96H100" vectorEffect="non-scaling-stroke" className="stroke-quantum-border" strokeWidth="1" />
          {ticks.filter(t => t > 0).map(t => <path key={t} d={`M0 ${y(t)}H100`} vectorEffect="non-scaling-stroke" className="stroke-quantum-border" strokeWidth="1" />)}
          {previous && (
            <path d={line(previous)} fill="none" vectorEffect="non-scaling-stroke" className="stroke-quantum-fgMuted" strokeWidth="2" strokeDasharray="4 4" strokeLinejoin="round" />
          )}
          <path d={`${line(current)}L${x(through)} 96L0 96Z`} className="fill-quantum-accent/10" />
          <path d={line(current)} fill="none" vectorEffect="non-scaling-stroke" className="stroke-quantum-accent" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          {hoverDay !== null && <path d={`M${x(day)} 0V96`} vectorEffect="non-scaling-stroke" className="stroke-quantum-fgMuted" strokeWidth="1" />}
        </svg>
        {current[day - 1] !== undefined && (
          <i className="absolute h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-quantum-accent ring-2 ring-quantum-card"
            style={{ left: `${x(day)}%`, top: `${y(current[day - 1]!)}%` }} />
        )}
      </div>
      <div aria-hidden="true" className={`mt-1 flex justify-between text-xs tabular-nums text-quantum-fgMuted ${gutter}`}>
        {axis.map(label => <span key={label}>{label}</span>)}
      </div>
      <table className="sr-only">
        <caption>Gasto acumulado por dia</caption>
        <thead><tr><th scope="col">Dia</th><th scope="col">{currentName}</th><th scope="col">{previousName}</th></tr></thead>
        <tbody>
          {[7, 14, 21, 28].filter(d => d <= through).map(d => (
            <tr key={d}><th scope="row">{dayLabel(d)}</th><td>{formatBRL(current[d - 1]!)}</td><td>{previous?.[d - 1] === undefined ? '—' : formatBRL(previous[d - 1]!)}</td></tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
