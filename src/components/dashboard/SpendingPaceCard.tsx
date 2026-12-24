import { formatBRL, type Centavos } from '../../shared/types/money';
import type { SpendingPace } from '../../lib/spendingPace';
import { PaceChart } from '../../shared/components/ui/PaceChart';

interface Props {
  pace: SpendingPace;
  month: number;
  onOpenDetails: () => void;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'] as const;

/** Quanto já saiu no mês, dia a dia, contra o mês anterior. Só dado realizado. */
export function SpendingPaceCard({ pace, month, onOpenDetails }: Props) {
  const name = MONTHS[month - 1]!;
  const previousName = MONTHS[(month + 10) % 12]!;
  const difference = pace.differenceCents;
  const comparison = difference === null ? null
    : difference === 0 ? 'O mesmo que'
      : `${formatBRL(Math.abs(difference) as Centavos)} a ${difference < 0 ? 'menos' : 'mais'} que`;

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

      <PaceChart
        current={pace.current} currentName={name}
        previous={pace.previousSameDayCents !== null ? pace.previous : null} previousName={previousName}
        days={31} dayLabel={day => `Dia ${day}`} axis={['1', '11', '21', '31']}
      />
    </section>
  );
}
