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
  const values = payroll.months.map(m => m.net);
  const max = Math.max(0, ...values);
  const min = Math.min(0, ...values);
  const span = max - min || 1;
  const y = (cents: number) => 84 - (cents - min) / span * 72;
  const points = values.map((cents, i) => `${12 + i * 28},${y(cents)}`).join(' ');
  const monthName = annualMonths[month]!;
  const payment = payroll.months[month]?.payment;
  const { gross, discounts, net } = payroll.totals;

  return <section aria-labelledby={titleId} className="space-y-4">
    <h3 id={titleId} className="font-semibold">Visão anual · {payroll.year}</h3>
    <p role="status" className="text-sm">12 competências e total anual conferidos até o centavo.</p>
    <p className="text-sm text-quantum-fgMuted">
      Estes são valores da ficha, não depósitos confirmados. A prévia não salva dados nem altera o saldo.
    </p>
    <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
      <div><dt>Bruto na ficha</dt><dd className="tabular-nums font-semibold">{format(gross)}</dd></div>
      <div><dt>Descontos em folha</dt><dd className="tabular-nums font-semibold">{format(discounts)}</dd></div>
      <div><dt>Líquido na ficha</dt><dd className="tabular-nums font-semibold">{format(net)}</dd></div>
      <div><dt>Percentual descontado</dt><dd className="tabular-nums font-semibold">{gross > 0 ? percent.format(discounts / gross) : 'Não se aplica'}</dd></div>
    </dl>

    <figure className="max-w-xl">
      <figcaption className="text-sm font-semibold">Evolução do líquido na ficha</figcaption>
      <svg aria-hidden="true" viewBox="0 0 332 102" className="w-full text-quantum-fg">
        <line x1="12" x2="320" y1={y(0)} y2={y(0)} stroke="currentColor" strokeOpacity=".35" />
        <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" />
        {values.map((cents, i) => <circle key={annualMonths[i]} cx={12 + i * 28} cy={y(cents)} r={month === i ? 4 : 2} fill="currentColor" />)}
        {annualMonths.map((label, i) => <text key={label} x={12 + i * 28} y="99" textAnchor="middle" fontSize="9" fill="currentColor">{label}</text>)}
      </svg>
    </figure>

    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <caption className="text-left font-semibold">Competências da ficha</caption>
        <thead><tr>
          <th scope="col">Mês</th><th scope="col">Bruto</th><th scope="col">Descontos</th><th scope="col">Líquido</th>
        </tr></thead>
        <tbody>
          {payroll.months.map((m, i) => <tr key={annualMonths[i]} className="border-t border-quantum-fgMuted/20 tabular-nums">
            <th scope="row" className="pr-2 py-1">{annualMonths[i]}</th>
            <td className="pr-2 whitespace-nowrap">{format(m.gross)}</td>
            <td className="pr-2 whitespace-nowrap">{format(m.discounts)}</td>
            <td className="whitespace-nowrap">{format(m.net)}</td>
          </tr>)}
        </tbody>
      </table>
    </div>

    <AnnualPayrollComparison payroll={payroll} format={format} />
    <AnnualEarningsCompositionPanel payroll={payroll} classification={classification} onClassificationChange={onClassificationChange} />

    <div className="space-y-2">
      <label htmlFor={monthId} className="text-sm font-semibold">Ver rubricas do mês</label>
      <select id={monthId} value={month} onChange={event => setMonth(Number(event.currentTarget.value))}
        className="ml-2 rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1 text-sm">
        {annualMonths.map((label, i) => <option key={label} value={i}>{label}</option>)}
      </select>
      <p className="text-sm text-quantum-fgMuted">Situação na ficha: {payment ?? 'não identificada'}.</p>
      <ul aria-label={`Rubricas de ${monthName}`} className="divide-y divide-quantum-fgMuted/20 text-sm">
        {payroll.rubrics.map((r, i) => <li key={`${r.nature}:${r.code}:${i}`} className="flex flex-wrap justify-between gap-2 py-1">
          <span>{r.description} <span className="text-quantum-fgMuted">({r.nature.toLowerCase()})</span></span>
          <span className="tabular-nums">{(r.months[month] === null || r.months[month] === undefined) ? 'Sem valor na ficha' : format(r.months[month])}</span>
        </li>)}
      </ul>
    </div>
  </section>;
}
