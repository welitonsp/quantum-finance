// Gráficos da aba Gastos: colunas por fatura (cada coluna é um botão, com escala em R$ e média) e rosca
// por categoria. SVG e botões simples, sem biblioteca. Os valores vêm prontos.
import { invoiceMonthLabel, valueTicks } from '../../../lib/cardCharts';
import type { SpendMonth } from '../../../lib/cardSpending';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCompactCurrency, formatCurrency } from '../../../utils/formatters';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

interface ColumnsProps {
  months: readonly SpendMonth[];
  /** Faturas do período em foco. */
  active: ReadonlySet<string>;
  color?: string;
  label: string;
  onPick: (competencia: string) => void;
}

const HEIGHT = 'h-36 lg:h-48';

/** Colunas por fatura, com linhas de valor em R$ e a linha da média das faturas fechadas. */
export function InvoiceColumns({ months, active, color = 'var(--q-accent)', label, onPick }: ColumnsProps) {
  const closed = months.filter(m => m.invoice.status !== 'aberta');
  const average = closed.length > 1 ? Math.round(closed.reduce((s, m) => s + m.cents, 0) / closed.length) : 0;
  const ticks = valueTicks(Math.max(0, ...months.map(m => m.cents)));
  const top = ticks[ticks.length - 1]!;
  const at = (cents: number) => `${(Math.max(0, cents) / top) * 100}%`;
  return (
    <div>
      {average > 0 && (
        <p className="mb-3 flex items-center gap-2 text-xs text-quantum-fgMuted">
          <span aria-hidden="true" className="w-5 border-t-2 border-dashed border-quantum-fg" />
          <span>Média por fatura: <strong className="font-semibold tabular-nums text-quantum-fg">{brl(average)}</strong></span>
        </p>
      )}
      <div className="flex gap-2">
        <div aria-hidden="true" className={`relative ${HEIGHT} w-12 shrink-0 text-right text-[11px] tabular-nums text-quantum-fgMuted`}>
          {ticks.map(t => (
            <span key={t} className="absolute right-0 translate-y-1/2 whitespace-nowrap leading-none" style={{ bottom: at(t) }}>{formatCompactCurrency(fromCentavos(t))}</span>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 ${HEIGHT}`}>
            {ticks.map(t => <span key={t} className="absolute inset-x-0 border-t border-quantum-border" style={{ bottom: at(t) }} />)}
          </div>
          <div role="group" aria-label={label} className="relative flex items-end gap-0.5 sm:gap-2">
            {months.map(({ invoice, cents }) => {
              const on = active.has(invoice.competencia);
              const name = invoiceMonthLabel(invoice);
              return (
                <button
                  key={invoice.competencia}
                  type="button"
                  aria-pressed={on}
                  aria-label={`Fatura de ${name}${invoice.status === 'aberta' ? ', aberta' : ''}: ${brl(cents)}`}
                  title={`${name}: ${brl(cents)}`}
                  onClick={() => onPick(invoice.competencia)}
                  className="group flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-lg"
                >
                  <span className={`flex ${HEIGHT} w-full items-end justify-center`}>
                    <span
                      className="block w-full max-w-6 rounded-t lg:max-w-10 transition-colors"
                      style={{ height: cents > 0 ? `max(3px, ${at(cents)})` : 0, background: on ? color : `color-mix(in srgb, ${color} 32%, var(--q-card))` }}
                    />
                  </span>
                  <span className={`text-xs ${on ? 'font-semibold text-quantum-fg' : 'text-quantum-fgMuted'}`}>{name.slice(0, 3)}</span>
                </button>
              );
            })}
          </div>
          {average > 0 && (
            <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 ${HEIGHT}`}>
              <span data-testid="linha-media" className="absolute inset-x-0 border-t-2 border-dashed border-quantum-fg" style={{ bottom: at(average) }} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export interface DonutSlice { name: string; cents: number; color: string }

interface DonutProps {
  slices: readonly DonutSlice[];
  totalCents: number;
  caption: string;
  onPick: (name: string) => void;
}

const R = 60;
const LENGTH = 2 * Math.PI * R;
const GAP = 2;

/** Rosca com o total no centro. A lista ao lado dá os mesmos dados por teclado e leitor de tela. */
export function SpendDonut({ slices, totalCents, caption, onPick }: DonutProps) {
  const sum = slices.reduce((s, x) => s + x.cents, 0);
  let offset = 0;
  return (
    <div className="relative mx-auto aspect-square w-full max-w-56">
      <svg viewBox="0 0 150 150" className="h-full w-full -rotate-90" role="img"
        aria-label={`Gasto por categoria. ${slices.map(s => `${s.name} ${brl(s.cents)}`).join('; ')}`}>
        {sum > 0 && slices.map(s => {
          const size = (s.cents / sum) * LENGTH;
          const start = offset;
          offset += size;
          const gap = slices.length > 1 ? GAP : 0;
          return (
            <circle
              key={s.name}
              cx="75" cy="75" r={R} fill="none" strokeWidth="20"
              style={{ stroke: s.color }}
              strokeDasharray={`${Math.max(0.5, size - gap)} ${LENGTH}`}
              strokeDashoffset={-start}
              className="cursor-pointer transition-opacity hover:opacity-80"
              onClick={() => onPick(s.name)}
            >
              <title>{`${s.name}: ${brl(s.cents)}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
        <span className="text-xs text-quantum-fgMuted">{caption}</span>
        <span className="text-lg font-semibold tabular-nums tracking-tight text-quantum-fg">{brl(totalCents)}</span>
      </div>
    </div>
  );
}
