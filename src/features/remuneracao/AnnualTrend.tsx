import type { Centavos } from '../../shared/types/money';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';

type Props = {
  payroll: AnnualPayroll;
  format: (v: Centavos) => string;
  present?: ReadonlySet<number> | undefined;
  month: number | null;
  select: (index: number) => void;
};

/** Barras e tabela compartilham a competência. Ausência nunca equivale a um pagamento de zero. */
export default function AnnualTrend({ payroll, format, present, month, select }: Props) {
  const values = payroll.months.map((row, i) => present && !present.has(i) ? null : row);
  const max = Math.max(1, ...values.map(row => Math.abs(row?.net ?? 0)));
  const negative = values.some(row => row && row.net < 0);
  const last = values.reduce((index, row, i) => row ? i : index, -1);
  const index = month ?? last;
  const focus = values[index];
  return <section aria-label="Evolução do líquido" className="min-w-0 rounded-2xl border border-quantum-border bg-quantum-card p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h4 className="font-semibold">Líquido mês a mês</h4>
      <p className="text-sm tabular-nums" aria-live="polite">
        {index >= 0 && annualMonths[index]} {focus ? '· ' + format(focus.net) : '· Sem registro'}
      </p>
    </div>
    <div className="mt-3 flex gap-0.5 sm:gap-2">
      {values.map((row, i) => {
        const net = row?.net ?? 0;
        const label = annualMonths[i] + ' · ' + (row ? format(row.net) : 'Sem registro');
        return <button type="button" key={i} title={label} aria-label={'Destacar ' + label} aria-pressed={month === i}
          onClick={() => select(i)} className="min-w-0 flex-1 rounded-md px-0.5 text-xs hover:bg-quantum-accentDim focus-visible:outline focus-visible:outline-quantum-accent">
          <span aria-hidden="true" className="relative block h-16">
            {net === 0 ? <span className="absolute inset-x-0 text-quantum-fgMuted" style={{ bottom: negative ? '40%' : 0 }}>{row ? '0' : '–'}</span> :
              <span className={'absolute inset-x-0 mx-auto max-w-24 rounded-sm ' +
                (net < 0 ? 'bg-quantum-red' : i === index ? 'bg-quantum-accent' : 'bg-quantum-accent/50')}
                style={{ height: Math.abs(net) / max * (negative ? 50 : 100) + '%',
                  ...(net < 0 ? { top: '50%' } : { bottom: negative ? '50%' : 0 }) }} />}
          </span>
          <span aria-hidden="true" className={'mt-1 block ' + (i === index ? 'font-bold underline underline-offset-2' : 'text-quantum-fgMuted')}>
            <span className="sm:hidden">{String(i + 1).padStart(2, '0')}</span><span className="hidden sm:inline">{annualMonths[i]}</span>
          </span>
        </button>;
      })}
    </div>
  </section>;
}
