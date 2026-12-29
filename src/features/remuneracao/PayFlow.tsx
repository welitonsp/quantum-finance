import { formatBRL } from '../../shared/types/money';
import { PayTool } from './PayControls';

type Slice = { label: string; cents: number; color: string };

/** Sankey de uma origem. A mesma lista alimenta a faixa, o gráfico e o resumo textual. */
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
  if (!bands.length) return null;
  const height = 180 + 14 * (bands.length - 1);
  return <PayTool title="Para onde vai meu salário?">
    <div className="grid min-w-0 items-center gap-4 lg:grid-cols-2">
      <figure className="min-w-0">
        <figcaption className="mb-2 font-semibold">Do bruto de {formatBRL(gross)} ao líquido</figcaption>
        <svg aria-hidden="true" viewBox={`0 0 450 ${height}`} className="max-h-60 w-full">
          {bands.map(({ start, end, size, color }, i) => <g key={i} fill={color}>
            <path opacity=".65" d={`M8 ${start} C220 ${start} 230 ${end} 442 ${end} v${size} C230 ${end + size} 220 ${start + size} 8 ${start + size}Z`} />
            <rect x="442" y={end} width="8" height={size} />
            <rect y={start} width="8" height={size} />
          </g>)}
        </svg>
      </figure>
      <ol className="min-w-0 divide-y divide-quantum-border">
        {bands.map((band, i) => <li className="flex flex-wrap justify-between gap-2 py-2" key={i}>
          <span><span className="mr-2 inline-block h-3 w-3 rounded-full" style={{ background: band.color }} />{band.label}</span>
          <strong className="tabular-nums">{formatBRL(band.cents)}</strong>
        </li>)}
      </ol>
    </div>
  </PayTool>;
}
