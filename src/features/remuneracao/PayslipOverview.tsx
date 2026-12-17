import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';

/** Cores das categorias visuais (só apresentação; não interferem em valores). */
const DISCOUNT_COLORS = ['#F59E0B', '#E5484D', '#8B5CF6', '#3E7BFA'] as const;
const EARNING_COLORS = ['#0E9F5C', '#14B8A6', '#3E7BFA', '#8B5CF6', '#F59E0B'] as const;
const OTHER_COLOR = '#94A3B8';

type Slice = { label: string; cents: number; color: string };

/**
 * Agrupa os descontos por descrição para a barra "do bruto ao líquido": os três maiores aparecem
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
    { label: 'Líquido', cents: preview.net, color: '#FFFFFF' },
    ...top,
    ...(rest > 0 ? [{ label: 'Outros descontos', cents: rest, color: OTHER_COLOR }] : []),
  ].filter(slice => slice.cents > 0);
}

const monthLabel = (value: string) => value.split('-').reverse().join('/');
const initial = (text: string) => (text.trim()[0] ?? '·').toUpperCase();

export default function PayslipOverview({ preview, format }: {
  preview: RhnetPreview;
  format: (value: Centavos) => string;
}) {
  const slices = payslipSlices(preview);
  const total = slices.reduce((sum, slice) => sum + slice.cents, 0) || 1;
  const earnings = preview.items.map((item, index) => ({ item, index })).filter(({ item }) => item.nature === 'Provento');
  const discounts = preview.items.map((item, index) => ({ item, index })).filter(({ item }) => item.nature === 'Desconto');
  let earningColor = 0;
  let discountColor = 0;
  return <div className="space-y-4">
    <section aria-label="Resumo do contracheque"
      className="rounded-[20px] bg-quantum-accent p-5 text-[color:var(--q-on-accent)] sm:p-6">
      <p role="status" className="text-sm opacity-90">Totais conferidos até o centavo.</p>
      <dl className="mt-1">
        <div className="flex flex-wrap items-baseline gap-x-2 text-sm opacity-90">
          <dt>Líquido da competência</dt><dd className="font-semibold">{monthLabel(preview.reference)}</dd>
        </div>
        <div>
          <dt className="sr-only">Líquido</dt>
          <dd className="mt-1 break-words text-4xl font-extrabold leading-none tabular-nums sm:text-5xl">{format(preview.net)}</dd>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <div className="rounded-full bg-white/20 px-3 py-1"><dt className="inline">Bruto </dt><dd className="inline tabular-nums font-semibold">{format(preview.gross)}</dd></div>
          <div className="rounded-full bg-white/20 px-3 py-1"><dt className="inline">Descontos </dt><dd className="inline tabular-nums font-semibold">{format(preview.discounts)}</dd></div>
        </div>
      </dl>
      <div aria-hidden="true" className="mt-5 flex h-4 overflow-hidden rounded-full bg-white/20">
        {slices.map(slice => <span key={slice.label} className="block h-full"
          style={{ width: `${(slice.cents / total) * 100}%`, background: slice.color }} />)}
      </div>
      <ul aria-label="Do bruto ao líquido" className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs opacity-95">
        {slices.map(slice => <li key={slice.label} className="flex items-center gap-1.5">
          <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: slice.color }} />
          {slice.label} {Math.round((slice.cents / total) * 100)}%
        </li>)}
      </ul>
    </section>

    <section aria-label="O que você recebeu e o que foi descontado" className="rounded-[20px] border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <h3 className="text-base font-semibold">O que você recebeu e o que foi descontado</h3>
      <ul aria-label="Rubricas conferidas" className="mt-2 text-sm">
        {[['Proventos', earnings] as const, ['Descontos', discounts] as const].map(([group, rows]) => rows.length > 0 && [
          <li key={group} aria-hidden="true" className="pt-3 pb-1 text-xs font-semibold text-quantum-fgMuted">{group}</li>,
          ...rows.map(({ item, index }) => {
            const isDiscount = item.nature === 'Desconto';
            const color = isDiscount
              ? DISCOUNT_COLORS[discountColor++ % DISCOUNT_COLORS.length]
              : EARNING_COLORS[earningColor++ % EARNING_COLORS.length];
            return <li key={`${item.code}-${index}`} className="flex items-center gap-3 border-t border-quantum-border py-2.5 first-of-type:border-t-0">
              <span aria-hidden="true" className="grid h-9 w-9 flex-none place-items-center rounded-xl text-sm font-bold text-white"
                style={{ background: color }}>{initial(item.description)}</span>
              <span className="min-w-0 flex-1 break-words">{item.description}{item.quantity
                ? <> <span className="text-quantum-fgMuted">({item.quantity})</span></> : null}</span>
              <span className={`whitespace-nowrap font-semibold tabular-nums ${isDiscount ? 'text-quantum-red' : ''}`}>
                {isDiscount ? '−' : ''}{format(item.cents)}
              </span>
            </li>;
          }),
        ])}
      </ul>
    </section>
  </div>;
}
