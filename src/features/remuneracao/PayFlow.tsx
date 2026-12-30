import { formatBRL } from '../../shared/types/money';


type Slice = { label: string; cents: number; color: string };

/** Sankey de uma origem. A mesma lista alimenta o gráfico e o resumo textual. */
export function flowBands(slices: Slice[], gross: number) {
  if (!gross || slices.some(s => s.cents <= 0) || slices.reduce((sum, s) => sum + s.cents, 0) !== gross) return [];
  const height = 180;
  const gap = 14;
  let offset = 0;
  return slices.map((slice, i) => {
    const size = height * slice.cents / gross;
    const start = offset + gap * (slices.length - 1) / 2;
    const end = offset + gap * i;
    offset += size;
    return { ...slice, start, end, size };
  });
}

export default function PayFlow({ slices, gross }: { slices: Slice[]; gross: number }) {
  const bands = flowBands(slices, gross);
  if (!bands.length) return <p>Confira a composição nas rubricas abaixo.</p>;
  const net = bands.find(band => band.label === 'Líquido')?.cents ?? 0;
  const height = 180 + 14 * (bands.length - 1);
  return <section className="pay-flow min-w-0">
    <h4 className="mb-3 text-base font-semibold">Para onde vai meu salário?</h4>
    <div className="grid min-w-0 items-center gap-4">
      <figure className="min-w-0">
        <figcaption className="sr-only">Do bruto de {formatBRL(gross)} ao líquido</figcaption>
        {bands.length <= 2 ? <svg aria-hidden="true" viewBox="0 0 120 120" className="mx-auto h-36 max-w-full">
          <g transform="rotate(-90 60 60)" fill="none" strokeWidth="11">
            <circle cx="60" cy="60" r="50" stroke={bands[0]!.color} />
            {bands[1] && <circle cx="60" cy="60" r="50" stroke={bands[1].color} pathLength="100"
              strokeDasharray={100 * bands[1].cents / gross + ' 100'} />}
          </g>
          <text x="60" y="61" textAnchor="middle" className="fill-current text-xl font-semibold">{Math.round(100 * net / gross)}%</text>
          <text x="60" y="77" textAnchor="middle" className="fill-current text-xs">líquido</text>
        </svg> : <svg aria-hidden="true" viewBox={`0 0 450 ${height}`} className="max-h-40 w-full">
          {bands.map(({ start, end, size, color }, i) => <g key={i} fill={color}>
            <path opacity=".65" d={`M8 ${start} C220 ${start} 230 ${end} 442 ${end} v${size} C230 ${end + size} 220 ${start + size} 8 ${start + size}Z`} />
            <rect x="442" y={end} width="8" height={size} />
            <rect y={start} width="8" height={size} />
          </g>)}
        </svg>}
      </figure>
      <ol aria-label="Do bruto ao líquido" className="min-w-0 divide-y divide-quantum-border">
        {bands.map((band, i) => <li className="flex flex-wrap items-center justify-between gap-x-2 py-1.5" key={i}>
          <span><span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: band.color }} />{band.label}</span>
          <span className="min-w-0 text-right tabular-nums">
            <strong>{formatBRL(band.cents)} · {Math.round(100 * band.cents / gross)}%</strong>
          </span>
        </li>)}
      </ol>
    </div>
  </section>;
}
