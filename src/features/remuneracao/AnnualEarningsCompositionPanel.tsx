import BuyingPowerPanel from './BuyingPowerPanel';
import { PayTool } from './PayControls';
import { useId, useState } from 'react';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import {
  annualEarningsByMonth, annualEarningsComposition, earningTypeLabels, earningTypes, emptyEarningClassification,
  suggestEarningClassification, type EarningClassification,
} from './annualEarningsComposition';
import { formatPayrollReportMoney } from './annualPayrollReport';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

export default function AnnualEarningsCompositionPanel({ payroll, classification, onClassificationChange, present }: {
  present?: ReadonlySet<number>;
  payroll: AnnualPayroll;
  classification: EarningClassification;
  onClassificationChange: (next: EarningClassification) => void;
}) {
  const title = useId();
  const [month, setMonth] = useState<number | null>(null);
  const [suggestionCount, setSuggestionCount] = useState<number | null>(null);
  const { choices, suggested } = classification;
  const result = annualEarningsComposition(payroll, month, choices);
  const classified = Object.keys(choices).length > 0;
  const monthly = classified ? annualEarningsByMonth(payroll, choices).filter(row => !present || present.has(row.month)) : [];
  const control = 'block max-w-full rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1 text-sm';
  function suggest() {
    const next = suggestEarningClassification(payroll, classification);
    setSuggestionCount(next.suggested.size - suggested.size);
    onClassificationChange(next);
  }
  return <><section aria-labelledby={title} className={`${moduleCard} p-4`}>
    <details>
      <summary id={title} className="cursor-pointer font-semibold">Composição dos proventos</summary>
      <div className="mt-3 space-y-3">
        <p className="text-sm text-quantum-fgMuted">Separe o salário regular, os extras e o 13º. Classifique só as rubricas que você reconhece, ou peça uma sugestão pelo nome e confira cada linha. A escolha vale para a linha da ficha inteira e não altera os totais. Ao trocar de documento, ano ou fonte, revise novamente.</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={suggest} className={moduleSecondaryButton}>Sugerir tipos pelo nome</button>
          {classified && <button type="button" onClick={() => { setSuggestionCount(null); onClassificationChange(emptyEarningClassification); }}
            className={moduleSecondaryButton}>Limpar classificação</button>}
        </div>
        {suggestionCount !== null && <p className="text-sm">{suggestionCount === 0
          ? 'Nenhuma rubrica sem tipo teve nome reconhecido. Classifique as restantes à mão.'
          : `${suggestionCount} ${suggestionCount === 1 ? 'rubrica recebeu' : 'rubricas receberam'} um tipo sugerido pelo nome. Confira antes de usar.`}</p>}
        <label className="block text-sm">Competência da composição
          <select className={control} value={month ?? 'all'} onChange={event => {
            const value = event.currentTarget.value;
            setMonth(value === 'all' ? null : Number(value));
          }}>
            <option value="all">{present ? 'Meses salvos' : 'Ano completo'}</option>
            {annualMonths.map((label, index) => (!present || present.has(index)) && <option key={label} value={index}>{label}</option>)}
          </select>
        </label>
        {!result ? <p role="alert" className="text-sm">Os proventos não fecham com o bruto da ficha. Não foi possível mostrar a composição.</p> : <>
          <dl aria-label="Totais por tipo de provento" className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
            {earningTypes.map(type => <div key={type}>
              <dt>{earningTypeLabels[type]}</dt><dd className="font-semibold tabular-nums">{formatPayrollReportMoney(result.totals[type])}</dd>
            </div>)}
          </dl>
          {result.rows.length ? <ul aria-label="Revisão dos proventos" className="divide-y divide-quantum-fgMuted/20">
            {result.rows.map(row => <li key={row.index} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <span>{row.code} · {row.description}{suggested.has(row.index) && <span className="ml-1 text-quantum-fgMuted">(sugerido pelo nome)</span>}</span>
              <span className="tabular-nums">{formatPayrollReportMoney(BigInt(row.value))}</span>
              <select aria-label={`Tipo de provento: ${row.code} ${row.description}, linha ${row.index + 1}`} className={control}
                value={row.type} onChange={event => {
                  const choice = earningTypes.find(type => type === event.currentTarget.value);
                  if (!choice) return;
                  const nextSuggested = new Set(suggested);
                  nextSuggested.delete(row.index);
                  onClassificationChange({ choices: { ...choices, [row.index]: choice }, suggested: nextSuggested });
                }}>
                {earningTypes.map(type => <option key={type} value={type}>{earningTypeLabels[type]}</option>)}
              </select>
            </li>)}
          </ul> : <p role="status" className="text-sm">Sem proventos com valor na ficha para esta competência.</p>}
        </>}
        {monthly.length > 0 && <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="text-left font-medium">Regular, extras e 13º por mês</caption>
            <thead><tr>
              <th scope="col">Mês</th>
              {earningTypes.map(type => <th key={type} scope="col">{earningTypeLabels[type]}</th>)}
            </tr></thead>
            <tbody>{monthly.map(({ month: index, totals }) => <tr key={index} className="border-t border-quantum-fgMuted/20 tabular-nums">
              <th scope="row" className="py-1 pr-2">{annualMonths[index]}</th>
              {totals
                ? earningTypes.map(type => <td key={type} className="whitespace-nowrap pr-2">{formatPayrollReportMoney(totals[type])}</td>)
                : <td colSpan={earningTypes.length}>Os proventos deste mês não fecham com o bruto.</td>}
            </tr>)}</tbody>
          </table>
        </div>}
      </div>
    </details>
  </section>
    <PayTool title="Meu salário acompanhou a inflação?"><BuyingPowerPanel rows={monthly} year={payroll.year} /></PayTool>
  </>;
}
