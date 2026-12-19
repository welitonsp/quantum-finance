import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

/** Cores da faixa "do bruto ao líquido" (só apresentação; não interferem em valores). */
const DISCOUNT_COLORS = ['#D08A1E', '#B4423A', '#7B5CC4', '#3E7BFA'] as const;
const OTHER_COLOR = '#8A948F';

type Slice = { label: string; cents: number; color: string };

/**
 * Agrupa os descontos por descrição para a faixa "do bruto ao líquido": os três maiores aparecem
 * pelo nome e o restante vira "Outros descontos". Soma inteira em centavos; a largura é só visual.
 */
export function payslipSlices(preview: Pick<RhnetPreview, 'net' | 'items'>): Slice[] {
  const byLabel = new Map<string, number>();
  for (const item of preview.items) {
    if (item.nature !== 'Desconto') continue;
    byLabel.set(item.description, (byLabel.get(item.description) ?? 0) + item.cents);
  }
  const sorted = [...byLabel].sort((a, b) => b[1] - a[1]);
  const top = sorted.slice(0, 3).map(([label, cents], index) => ({ label, cents, color: DISCOUNT_COLORS[index]! }));
  const rest = sorted.slice(3).reduce((sum, [, cents]) => sum + cents, 0);
  return [
    { label: 'Líquido', cents: preview.net, color: 'rgb(var(--q-accent-rgb))' },
    ...top,
    ...(rest > 0 ? [{ label: 'Outros descontos', cents: rest, color: OTHER_COLOR }] : []),
  ].filter(slice => slice.cents > 0);
}

const monthLabel = (value: string) => value.split('-').reverse().join('/');

function RubricTable({ title, rows, total, tone, format }: {
  title: string;
  rows: { item: RhnetPreview['items'][number]; index: number }[];
  total: Centavos;
  tone: 'earning' | 'discount';
  format: (value: Centavos) => string;
}) {
  const color = tone === 'discount' ? 'text-quantum-red' : 'text-quantum-accent';
  return <section aria-label={title} className="min-w-0">
    <h4 className="flex items-center justify-between gap-2 px-4 py-3 text-sm font-semibold sm:px-5 lg:py-4 lg:text-base">
      <span>{title}</span><span className={`tabular-nums ${color}`}>{format(total)}</span>
    </h4>
    <table className="w-full text-sm lg:text-[15px]">
      <thead><tr className="border-t border-quantum-border text-xs text-quantum-fgMuted">
        <th scope="col" className="hidden px-5 py-2 text-left font-normal sm:table-cell">Código</th>
        <th scope="col" className="px-4 py-2 text-left font-normal sm:px-0">Rubrica</th>
        <th scope="col" className="px-4 py-2 text-right font-normal sm:px-5">Valor</th>
      </tr></thead>
      <tbody>
        {rows.length ? rows.map(({ item, index }) => <tr key={`${item.code}-${index}`} className="border-t border-quantum-border">
          <td className="hidden px-5 py-2.5 align-top text-xs tabular-nums text-quantum-fgMuted sm:table-cell">{item.code}</td>
          <td className="break-words px-4 py-2.5 align-top sm:px-0 lg:py-3">{item.description}{item.quantity
            ? <span className="text-quantum-fgMuted"> · {item.quantity}</span> : null}</td>
          <td className="whitespace-nowrap px-4 py-2.5 text-right align-top tabular-nums sm:px-5">{format(item.cents)}</td>
        </tr>) : <tr className="border-t border-quantum-border">
          <td colSpan={3} className="px-4 py-2.5 text-quantum-fgMuted sm:px-5">Nenhuma rubrica</td>
        </tr>}
      </tbody>
    </table>
  </section>;
}

/** Contracheque no formato de holerite: conta do bruto ao líquido e vencimentos e descontos lado a lado. */
export default function PayslipOverview({ preview, format }: {
  preview: RhnetPreview;
  format: (value: Centavos) => string;
}) {
  const slices = payslipSlices(preview);
  const total = slices.reduce((sum, slice) => sum + slice.cents, 0) || 1;
  const indexed = preview.items.map((item, index) => ({ item, index }));
  const earnings = indexed.filter(({ item }) => item.nature === 'Provento');
  const discounts = indexed.filter(({ item }) => item.nature === 'Desconto');
  return <article aria-label="Contracheque conferido" className={`overflow-hidden ${moduleCard}`}>
    <header className="flex flex-wrap items-center justify-between gap-2 border-b border-quantum-border px-4 py-3 sm:px-5">
      <dl className="flex items-baseline gap-2">
        <dt className="text-sm text-quantum-fgMuted">Competência</dt><dd className="text-lg font-semibold">{monthLabel(preview.reference)}</dd>
      </dl>
      <p role="status" className="text-sm text-quantum-fgMuted">Totais conferidos até o centavo.</p>
    </header>
    <dl className="flex flex-wrap items-end gap-x-4 gap-y-2 px-4 pt-5 sm:px-5 lg:gap-x-6 lg:px-6 lg:pt-6">
      <div><dt className="text-sm text-quantum-fgMuted">Bruto</dt><dd className="text-xl font-semibold tabular-nums lg:text-2xl">{format(preview.gross)}</dd></div>
      <span aria-hidden="true" className="pb-0.5 text-xl text-quantum-fgMuted">−</span>
      <div><dt className="text-sm text-quantum-fgMuted">Descontos</dt><dd className="text-xl font-semibold tabular-nums lg:text-2xl text-quantum-red">{format(preview.discounts)}</dd></div>
      <span aria-hidden="true" className="pb-0.5 text-xl text-quantum-fgMuted">=</span>
      <div className="basis-full sm:basis-auto"><dt className="text-sm text-quantum-fgMuted">Líquido</dt><dd className="text-3xl font-semibold tabular-nums lg:text-4xl text-quantum-accent">{format(preview.net)}</dd></div>
    </dl>
    <div aria-hidden="true" className="mx-4 mt-4 flex h-2.5 overflow-hidden rounded-full bg-quantum-bgSecondary sm:mx-5">
      {slices.map(slice => <span key={slice.label} className="block h-full"
        style={{ width: `${(slice.cents / total) * 100}%`, background: slice.color }} />)}
    </div>
    <ul aria-label="Do bruto ao líquido" className="flex flex-wrap gap-x-4 gap-y-1 px-4 pb-5 pt-2 text-xs lg:text-sm text-quantum-fgMuted sm:px-5">
      {slices.map(slice => <li key={slice.label} className="flex items-center gap-1.5">
        <span aria-hidden="true" className="inline-block h-2 w-2 rounded-full" style={{ background: slice.color }} />
        {slice.label} {Math.round((slice.cents / total) * 100)}%
      </li>)}
    </ul>
    <div role="group" aria-label="Rubricas conferidas" className="grid border-t border-quantum-border lg:grid-cols-2 lg:[&>section+section]:border-l [&>section+section]:border-t lg:[&>section+section]:border-t-0 [&>section]:border-quantum-border">
      <RubricTable title="Vencimentos" rows={earnings} total={preview.gross} tone="earning" format={format} />
      <RubricTable title="Descontos" rows={discounts} total={preview.discounts} tone="discount" format={format} />
    </div>
  </article>;
}
