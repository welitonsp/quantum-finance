// Gráficos da aba Gastos: colunas por fatura (cada coluna é um botão) e rosca
// por categoria. SVG e botões simples, sem biblioteca. Os valores vêm prontos.
import { invoiceMonthLabel } from '../../../lib/cardCharts';
import type { SpendMonth } from '../../../lib/cardSpending';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

interface ColumnsProps {
  months: readonly SpendMonth[];
  /** Faturas do período em foco. */
  active: ReadonlySet<string>;
  color?: string;
  label: string;
  onPick: (competencia: string) => void;
}

export function InvoiceColumns({ months, active, color = 'var(--q-accent)', label, onPick }: ColumnsProps) {
  const max = Math.max(1, ...months.map(m => m.cents));
  return (
    <div role="group" aria-label={label} className="flex items-end gap-0.5 sm:gap-2">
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
            className="group flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-lg pt-1"
          >
            <span className="flex h-24 w-full items-end justify-center">
              <span
                className={`block w-full max-w-5 rounded-t transition-opacity ${on ? '' : 'opacity-30 group-hover:opacity-60'}`}
                style={{ height: `${cents > 0 ? Math.max(3, (cents / max) * 100) : 0}%`, background: color }}
              />
            </span>
            <span className={`text-xs ${on ? 'font-semibold text-quantum-fg' : 'text-quantum-fgMuted'}`}>{name.slice(0, 3)}</span>
          </button>
        );
      })}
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
