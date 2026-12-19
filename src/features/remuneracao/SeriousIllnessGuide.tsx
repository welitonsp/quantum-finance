import { useState } from 'react';
import type { IncomeTaxClassification } from './annualTaxSummary';
import { applySeriousIllness, seriousIllnessEligibility, type IllnessAnswers, type IncomeKind } from './seriousIllness';
import { moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

type Row = { index: number; code: string; description: string };

const KINDS: ReadonlyArray<[IncomeKind, string]> = [
  ['retirement', 'Aposentadoria'], ['reform', 'Reforma (militar)'], ['pension', 'Pensão'], ['active', 'Remuneração da ativa'],
];

/** IR-007b: isenção por moléstia grave, passo a passo, só para os proventos escolhidos. */
export default function SeriousIllnessGuide({ rows, income, onIncomeChange }: {
  rows: readonly Row[]; income: IncomeTaxClassification; onIncomeChange: (next: IncomeTaxClassification) => void;
}) {
  const [answers, setAnswers] = useState<IllnessAnswers>({ kind: null, officialReport: null, reportValid: null });
  const [chosen, setChosen] = useState<number[]>([]);
  const [applied, setApplied] = useState(0);
  const result = seriousIllnessEligibility(answers);
  const yesNo = (key: 'officialReport' | 'reportValid', label: string) => <fieldset className="space-y-1">
    <legend className="text-sm">{label}</legend>
    <div className="flex gap-3 text-sm">
      {([true, false] as const).map(value => <label key={String(value)} className="flex items-center gap-1">
        <input type="radio" name={key} checked={answers[key] === value}
          onChange={() => setAnswers(a => ({ ...a, [key]: value, ...(key === 'officialReport' ? { reportValid: null } : {}) }))} />
        {value ? 'Sim' : 'Não'}
      </label>)}
    </div>
  </fieldset>;

  return <details className="text-sm">
    <summary className="cursor-pointer font-medium">Isenção por moléstia grave (guiada)</summary>
    <div className="mt-2 space-y-3">
      <p className="text-quantum-fgMuted">Vale só para proventos de aposentadoria, reforma ou pensão, com laudo de serviço médico oficial. Nada é marcado sozinho: você escolhe cada provento.</p>
      <fieldset className="space-y-1">
        <legend>Os proventos são de:</legend>
        <div className="flex flex-wrap gap-3">
          {KINDS.map(([kind, label]) => <label key={kind} className="flex items-center gap-1">
            <input type="radio" name="illness-kind" checked={answers.kind === kind}
              onChange={() => { setAnswers({ kind, officialReport: null, reportValid: null }); setChosen([]); }} />
            {label}
          </label>)}
        </div>
      </fieldset>
      {answers.kind && answers.kind !== 'active' && yesNo('officialReport', 'Há laudo pericial de serviço médico oficial (União, estado, DF ou município)?')}
      {answers.officialReport && yesNo('reportValid', 'O laudo estava válido no ano? (doença controlável tem laudo com prazo)')}
      {result.eligible === false && <p role="alert">{result.reason}</p>}
      {result.eligible === true && <>
        <p>Fundamento: {result.basis}. Marque só os proventos de {answers.kind === 'pension' ? 'pensão' : answers.kind === 'reform' ? 'reforma' : 'aposentadoria'}:</p>
        <ul className="space-y-1">
          {rows.map(row => <li key={row.index}><label className="flex items-center gap-2">
            <input type="checkbox" checked={chosen.includes(row.index)}
              onChange={e => setChosen(list => e.target.checked ? [...list, row.index] : list.filter(i => i !== row.index))} />
            {row.code} · {row.description}
          </label></li>)}
        </ul>
        <button type="button" disabled={chosen.length === 0} className={moduleSecondaryButton}
          onClick={() => { onIncomeChange(applySeriousIllness(income, result, chosen)); setApplied(chosen.length); setChosen([]); }}>
          Marcar como isentos
        </button>
        {applied > 0 && <p role="status">{applied} {applied === 1 ? 'provento marcado' : 'proventos marcados'} como isento. Guarde o laudo: a Receita pode pedir.</p>}
      </>}
    </div>
  </details>;
}
