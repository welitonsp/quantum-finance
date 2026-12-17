import { useId, useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import AnnualEarningsCompositionPanel from './AnnualEarningsCompositionPanel';
import AnnualPayrollComparison from './AnnualPayrollComparison';
import type { EarningClassification } from './annualEarningsComposition';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });

export default function AnnualPayrollPanel({ payroll, format, classification, onClassificationChange }: {
  payroll: AnnualPayroll;
  format: (cents: Centavos) => string;
  classification: EarningClassification;
  onClassificationChange: (next: EarningClassification) => void;
}) {
  const monthId = useId();
  const titleId = useId();
  const [month, setMonth] = useState(0);
  // Altura pelo maior entre bruto e descontos: mês com líquido negativo mostra o desconto excedente.
  const maxBar = Math.max(1, ...payroll.months.map(m => Math.max(m.gross, m.discounts)));
  const monthName = annualMonths[month]!;
  const payment = payroll.months[month]?.payment;
  const { gross, discounts, net } = payroll.totals;

  return <section aria-labelledby={titleId} className="space-y-4">
    <h3 id={titleId} className="text-lg font-bold">Visão anual · {payroll.year}</h3>
    <p role="status" className="text-sm">12 competências e total anual conferidos até o centavo.</p>
    <p className="text-sm text-quantum-fgMuted">
      Estes são valores da ficha, não depósitos confirmados. A prévia não salva dados nem altera o saldo.
    </p>
    <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4 [&>div]:min-w-0 [&>div]:rounded-[18px] [&>div]:p-4 [&_dt]:text-quantum-fgMuted [&_dd]:mt-1 [&_dd]:break-words [&_dd]:text-lg [&_dd]:font-bold [&_dd]:tabular-nums">
      <div className="bg-quantum-accentDim"><dt>Líquido na ficha</dt><dd>{format(net)}</dd></div>
      <div className="border border-quantum-border bg-quantum-card"><dt>Bruto na ficha</dt><dd>{format(gross)}</dd></div>
      <div className="bg-quantum-redDim"><dt>Descontos em folha</dt><dd>{format(discounts)}</dd></div>
      <div className="border border-quantum-border bg-quantum-card"><dt>Percentual descontado</dt><dd>{gross > 0 ? percent.format(discounts / gross) : 'Não se aplica'}</dd></div>
    </dl>

    <figure className="rounded-[20px] border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <figcaption className="text-sm font-semibold">Mês a mês: líquido e descontos</figcaption>
      <p className="mt-1 text-xs text-quantum-fgMuted">Toque num mês para ver as rubricas dele.</p>
      <div className="mt-3 flex h-44 items-end gap-1 sm:gap-2">
        {payroll.months.map((m, i) => {
          const label = annualMonths[i]!;
          const positiveNet = Math.max(0, m.net);
          const barTotal = positiveNet + Math.max(0, m.discounts);
          return <button key={label} type="button" aria-label={`Selecionar ${label}`} aria-pressed={month === i}
            onClick={() => setMonth(i)}
            className="group flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1 rounded-lg focus-visible:outline focus-visible:outline-2">
            <span aria-hidden="true" className={`flex w-full max-w-9 flex-col-reverse overflow-hidden rounded-md ${month === i ? 'ring-2 ring-quantum-fg ring-offset-2 ring-offset-quantum-card' : ''}`}
              style={{ height: `${(barTotal / maxBar) * 100}%` }}>
              <span className="block bg-quantum-accent" style={{ flex: positiveNet }} />
              <span className="block bg-quantum-red/80" style={{ flex: Math.max(0, m.discounts) }} />
            </span>
            <span aria-hidden="true" className={`text-[11px] ${month === i ? 'font-bold' : 'text-quantum-fgMuted'}`}>{label}</span>
          </button>;
        })}
      </div>
      <p aria-hidden="true" className="mt-2 flex gap-4 text-xs text-quantum-fgMuted">
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-quantum-accent" />Líquido</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2.5 w-2.5 rounded-full bg-quantum-red/80" />Descontos</span>
      </p>
    </figure>

    <div className="space-y-2 rounded-[20px] border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <div className="flex flex-wrap items-center gap-2">
        <label htmlFor={monthId} className="text-sm font-semibold">Ver rubricas do mês</label>
        <select id={monthId} value={month} onChange={event => setMonth(Number(event.currentTarget.value))}
          className="min-h-11 rounded-xl border border-quantum-border bg-quantum-card px-3 py-1 text-sm">
          {annualMonths.map((label, i) => <option key={label} value={i}>{label}</option>)}
        </select>
      </div>
      <p className="text-sm text-quantum-fgMuted">Situação na ficha: {payment ?? 'não identificada'}.</p>
      <ul aria-label={`Rubricas de ${monthName}`} className="divide-y divide-quantum-border text-sm">
        {payroll.rubrics.map((r, i) => <li key={`${r.nature}:${r.code}:${i}`} className="flex flex-wrap items-center justify-between gap-2 py-2">
          <span className="flex min-w-0 items-center gap-2">
            <span aria-hidden="true" className={`inline-block h-2.5 w-2.5 flex-none rounded-full ${r.nature === 'Desconto' ? 'bg-quantum-red' : 'bg-quantum-accent'}`} />
            <span>{r.description} <span className="text-quantum-fgMuted">({r.nature.toLowerCase()})</span></span>
          </span>
          <span className="tabular-nums">{(r.months[month] === null || r.months[month] === undefined) ? 'Sem valor na ficha' : format(r.months[month])}</span>
        </li>)}
      </ul>
    </div>

    <div className="overflow-x-auto rounded-[20px] border border-quantum-border bg-quantum-card p-4 sm:p-5">
      <table className="w-full text-left text-sm">
        <caption className="pb-2 text-left font-semibold">Competências da ficha</caption>
        <thead><tr className="text-quantum-fgMuted">
          <th scope="col" className="py-1 font-medium">Mês</th><th scope="col" className="font-medium">Bruto</th><th scope="col" className="font-medium">Descontos</th><th scope="col" className="font-medium">Líquido</th>
        </tr></thead>
        <tbody>
          {payroll.months.map((m, i) => <tr key={annualMonths[i]} className={`border-t border-quantum-border tabular-nums ${month === i ? 'bg-quantum-accentDim/60' : ''}`}>
            <th scope="row" className="pr-2 py-2">{annualMonths[i]}</th>
            <td className="pr-2 whitespace-nowrap">{format(m.gross)}</td>
            <td className="pr-2 whitespace-nowrap text-quantum-red">{format(m.discounts)}</td>
            <td className="whitespace-nowrap font-semibold">{format(m.net)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>

    <AnnualPayrollComparison payroll={payroll} format={format} />
    <AnnualEarningsCompositionPanel payroll={payroll} classification={classification} onClassificationChange={onClassificationChange} />

  </section>;
}
