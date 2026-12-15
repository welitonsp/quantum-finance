import { useId, useState } from 'react';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import { annualEarningsComposition, earningTypes, type EarningChoices } from './annualEarningsComposition';
import { formatPayrollReportMoney } from './annualPayrollReport';

const labels = {
  regular: 'Regular',
  extra: 'Extra',
  decimo: '13º salário',
  pending: 'Não classificado',
};

export default function AnnualEarningsCompositionPanel({ payroll }: { payroll: AnnualPayroll }) {
  const title = useId();
  const [month, setMonth] = useState<number | null>(null);
  const [choices, setChoices] = useState<EarningChoices>({});
  const result = annualEarningsComposition(payroll, month, choices);
  const control = 'block max-w-full rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1 text-sm';
  return <section aria-labelledby={title} className="rounded-lg border border-quantum-fgMuted/25 p-3">
    <details>
      <summary id={title} className="cursor-pointer font-semibold">Composição dos proventos</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-quantum-fgMuted">Classifique só as rubricas que você reconhece. A escolha vale para a linha da ficha inteira. Não confirma recorrência ou depósito, não altera os totais da folha e é descartada ao trocar de PDF.</p>
        <label className="block text-sm">Competência da composição
          <select className={control} value={month ?? 'all'} onChange={event => {
            const value = event.currentTarget.value;
            setMonth(value === 'all' ? null : Number(value));
          }}>
            <option value="all">Ano completo</option>
            {annualMonths.map((label, index) => <option key={label} value={index}>{label}</option>)}
          </select>
        </label>
        {!result ? <p role="alert" className="text-sm">Os proventos não fecham com o bruto da ficha. Não foi possível mostrar a composição.</p> : <>
          <dl aria-label="Totais por tipo de provento" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {earningTypes.map(type => <div key={type}>
              <dt>{labels[type]}</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(result.totals[type])}</dd>
            </div>)}
          </dl>
          {result.rows.length ? <ul aria-label="Revisão dos proventos" className="divide-y divide-quantum-fgMuted/20">
            {result.rows.map(row => <li key={row.index} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{row.code} · {row.description}</span>
              <span className="tabular-nums">{formatPayrollReportMoney(BigInt(row.value))}</span>
              <select aria-label={`Tipo de provento: ${row.code} ${row.description}, linha ${row.index + 1}`} className={control}
                value={row.type} onChange={event => {
                  const choice = earningTypes.find(type => type === event.currentTarget.value);
                  if (choice) setChoices(previous => ({ ...previous, [row.index]: choice }));
                }}>
                {earningTypes.map(type => <option key={type} value={type}>{labels[type]}</option>)}
              </select>
            </li>)}
          </ul> : <p role="status" className="text-sm">Sem proventos com valor na ficha para esta competência.</p>}
          {Object.keys(choices).length > 0 && <button type="button" onClick={() => setChoices({})} className="rounded border border-quantum-fgMuted px-3 py-2 text-sm">Limpar classificação</button>}
        </>}
      </div>
    </details>
  </section>;
}
