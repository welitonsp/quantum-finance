import BuyingPowerPanel from './BuyingPowerPanel';
import { PayTool } from './PayControls';
import { useId, useMemo, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import {
  annualEarningsByMonth, annualEarningsComposition, earningTypeLabels, earningTypes, emptyEarningClassification,
  suggestEarningClassification, type EarningClassification, type EarningType, proventoLabel,
} from './annualEarningsComposition';
import { formatPayrollReportMoney as money } from './annualPayrollReport';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

const colors: Record<EarningType, string> = {
  regular: 'bg-quantum-accent', benefit: 'bg-sky-500', extra: 'bg-amber-500',
  occasional: 'bg-violet-500', decimo: 'bg-teal-400', pending: 'bg-slate-400',
};

export default function AnnualEarningsCompositionPanel({ payroll, classification, onClassificationChange, present }: {
  present?: ReadonlySet<number>;
  payroll: AnnualPayroll;
  classification: EarningClassification;
  onClassificationChange: (next: EarningClassification) => void;
}) {
  const title = useId();
  const [month, setMonth] = useState<number | null>(null);
  const [review, setReview] = useState<'all' | 'pending' | null>(null);
  const { choices, suggested } = classification;
  const result = annualEarningsComposition(payroll, month, choices);
  const monthly = useMemo(() => annualEarningsByMonth(payroll, choices).filter(row => !present || present.has(row.month)),
    [payroll, choices, present]);
  const pending = result?.rows.filter(row => row.type === 'pending') ?? [];
  const visible = review === 'pending' ? pending : result?.rows ?? [];
  const types = earningTypes.filter(type => type !== 'pending' || pending.length > 0);
  const changed = Object.keys(choices).length > suggested.size;
  const control = 'min-h-11 max-w-full rounded-lg border border-quantum-border bg-quantum-card px-2 text-sm text-quantum-fg';

  return <><section aria-labelledby={title} className={`${moduleCard} min-w-0 space-y-3 p-4`}>
    <div className="flex flex-wrap items-center justify-between gap-x-3">
      <button type="button" aria-expanded={review === 'all'} aria-controls={title + '-lines'}
        className="flex min-h-11 items-center gap-2 text-left font-semibold"
        onClick={() => setReview(review === 'all' ? null : 'all')}>
        <span id={title}>Composição dos proventos</span>
        <ChevronDown size={16} aria-hidden="true" className={review === 'all' ? 'rotate-180' : ''} />
      </button>
      <select aria-label="Competência da composição" className={control} value={month ?? 'all'}
        onChange={e => setMonth(e.currentTarget.value === 'all' ? null : Number(e.currentTarget.value))}>
        <option value="all">{present ? 'Meses salvos' : 'Ano completo'}</option>
        {annualMonths.map((label, index) => (!present || present.has(index)) && <option key={label} value={index}>{label}</option>)}
      </select>
    </div>
    {!result ? <p role="alert" className="text-sm">Os proventos não fecham com o bruto da ficha. Confira os totais.</p> : <>
      {result.gross > 0n && types.every(type => result.totals[type] >= 0n) &&
        <div aria-hidden="true" className="flex h-2 gap-px overflow-hidden rounded-full">
          {types.filter(type => result.totals[type] > 0n).map(type => <span key={type} className={colors[type]}
            style={{ flexGrow: Number(result.totals[type]) / Number(result.gross) }} />)}
        </div>}
      <dl aria-label="Totais por tipo de provento" className="grid grid-cols-[repeat(auto-fit,minmax(min(100%,9rem),1fr))] gap-x-3 gap-y-4">
        {types.map(type => <div key={type} className="min-w-0">
          <dt className="flex items-center gap-1.5 text-xs text-quantum-fgMuted">
            <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${colors[type]}`} />{earningTypeLabels[type]}
          </dt>
          <dd className="mt-1 font-semibold tabular-nums [overflow-wrap:anywhere]">{money(result.totals[type])}</dd>
        </div>)}
      </dl>
      <div className="flex flex-wrap items-center justify-between gap-x-4 border-t border-quantum-border text-sm">
        <span className="pt-2 text-quantum-fgMuted">Bruto do período <strong className="ml-1 text-quantum-fg tabular-nums">{money(result.gross)}</strong></span>
        {pending.length > 0 ? <button type="button" aria-expanded={review === 'pending'} aria-controls={title + '-lines'}
          className="min-h-11 pt-2 font-semibold text-quantum-accent" onClick={() => setReview(review === 'pending' ? null : 'pending')}>
          {review === 'pending' ? 'Fechar revisão' : `Revisar ${pending.length} ${pending.length === 1 ? 'rubrica' : 'rubricas'}`}
        </button> : <span className="pt-2 text-quantum-accent" role="status">{result.rows.length ? 'Proventos classificados' : 'Sem proventos no período'}</span>}
      </div>
      <div id={title + '-lines'} hidden={!review} className="space-y-3 text-sm">
        {review && <>
          <p className="text-quantum-fgMuted">A categoria vale para todos os meses desta ficha. Confira a tributação separadamente no resumo do IR.</p>
          {visible.length > 0 && <ul aria-label="Revisão dos proventos" className="divide-y divide-quantum-border">
            {visible.map(row => <li key={row.index} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <span className="min-w-0 flex-1 basis-56 [overflow-wrap:anywhere]">{proventoLabel(row)}
                <span className="block text-xs text-quantum-fgMuted">{row.code} · {suggested.has(row.index) ? 'Automático' : row.type === 'pending' ? 'A classificar' : 'Escolha manual'}</span>
              </span>
              <span className="font-medium tabular-nums">{money(BigInt(row.value))}</span>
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
          </ul>}
          <div className="flex flex-wrap gap-x-5">
            <button type="button" className="min-h-11 font-medium text-quantum-accent" onClick={() => setReview(review === 'pending' ? 'all' : null)}>
              {review === 'pending' ? 'Ver todas as rubricas' : 'Fechar detalhes'}
            </button>
            {changed && <button type="button" className="min-h-11 text-quantum-fgMuted underline"
              onClick={() => onClassificationChange(suggestEarningClassification(payroll, emptyEarningClassification))}>
              Restaurar classificação automática
            </button>}
          </div>
          {review === 'all' && monthly.length > 0 && <div className="overflow-x-auto">
            <table className="w-full text-right text-sm">
              <caption className="text-left font-medium">Composição por mês</caption>
              <thead><tr>
                <th scope="col" className="text-left">Mês</th>
                {earningTypes.map(type => <th key={type} scope="col" className="px-2 py-2 text-xs font-medium">{earningTypeLabels[type]}</th>)}
              </tr></thead>
              <tbody>{monthly.map(({ month: index, totals }) => <tr key={index} className="border-t border-quantum-border tabular-nums">
                <th scope="row" className="sticky left-0 bg-quantum-card py-2 pr-2 text-left">{annualMonths[index]}</th>
                {totals
                  ? earningTypes.map(type => <td key={type} className="whitespace-nowrap px-2">{money(totals[type])}</td>)
                  : <td colSpan={earningTypes.length}>Os proventos deste mês não fecham com o bruto.</td>}
              </tr>)}</tbody>
            </table>
          </div>}
        </>}
      </div>
    </>}
  </section>
    <PayTool title="Meu salário acompanhou a inflação?"><BuyingPowerPanel rows={monthly} year={payroll.year} /></PayTool>
  </>;
}
