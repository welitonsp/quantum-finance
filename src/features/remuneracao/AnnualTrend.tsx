import MonthBars from './MonthBars';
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
  const last = values.reduce((index, row, i) => row ? i : index, -1);
  const index = month ?? last;
  const focus = values[index];
  return <section aria-label="Evolução do líquido" className="pay-trend min-w-0 rounded-2xl border border-quantum-border bg-quantum-card p-4">
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
      <h4 className="font-semibold">Líquido mês a mês</h4>
      <p className="text-xs text-quantum-fgMuted">Selecione um mês</p>
    </div>
    <div className="mt-2 sm:mt-3">
      <MonthBars selected={month} select={select} points={values.map((row, i) => ({
        label: annualMonths[i]!, net: row?.net,
        description: 'Destacar ' + annualMonths[i] + ' · ' + (row ? format(row.net) : 'Sem registro'),
      }))} />
    </div>
    <div aria-live="polite" aria-atomic="true" className="mt-2 flex flex-wrap items-center gap-x-6 gap-y-1 border-t border-quantum-border pt-2 text-sm sm:mt-3 sm:pt-3">
      {index >= 0 && <span className="font-semibold">{annualMonths[index]}/{payroll.year}</span>}
      {focus ? <>
        <dl className="flex flex-1 basis-64 flex-wrap justify-between gap-x-4 gap-y-1 tabular-nums sm:justify-start">
          <div><dt className="text-xs text-quantum-fgMuted">Líquido</dt><dd className="font-bold text-quantum-accent">{format(focus.net)}</dd></div>
          <div><dt className="text-xs text-quantum-fgMuted">Bruto</dt><dd>{format(focus.gross)}</dd></div>
          <div><dt className="text-xs text-quantum-fgMuted">Descontos</dt><dd>{format(focus.discounts)}</dd></div>
        </dl>
        {!present && <p className="text-quantum-fgMuted">Situação na ficha: {focus.payment ?? 'não identificada'}.</p>}
      </> : <p>Sem folha salva para este mês.</p>}
    </div>
  </section>;
}
