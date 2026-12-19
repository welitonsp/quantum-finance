import { useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { deductionCategories, reviewPayrollDeductions, type DeductionCategory, type DeductionChoices } from './reviewPayrollDeductions';

const categoryEntries = Object.entries(deductionCategories) as [DeductionCategory, string][];

export default function PayrollDeductionsReview({ preview, format }: {
  preview: RhnetPreview;
  format: (cents: Centavos) => string;
}) {
  const [choices, setChoices] = useState<DeductionChoices>({});
  const review = reviewPayrollDeductions(preview, choices);

  return <fieldset className={`min-w-0 space-y-2 ${moduleCard} p-4 text-sm`}>
    <legend className="px-1 font-semibold">Revisar descontos em folha</legend>
    <p>Esses valores já foram descontados do bruto. As categorias ficam só nesta prévia e não alteram o saldo, o orçamento nem as dívidas.</p>
    {!review ? <p role="alert">A soma das rubricas não coincide com os descontos do PDF.</p> :
      !review.rows.length ? <p>Nenhum desconto nesta folha.</p> : <>
        <ul className="divide-y divide-quantum-fgMuted/20">
          {review.rows.map(row => <li key={row.code} className="py-2">
            <label className="flex flex-wrap items-center justify-between gap-2">
              <span>{row.descriptions.join(' / ')} · {row.code} · {format(row.cents)}</span>
              <select className="w-full rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1 sm:w-auto"
                value={row.category ?? ''}
                onChange={event => {
                  const category = categoryEntries.find(([key]) => key === event.currentTarget.value)?.[0];
                  setChoices(previous => ({ ...previous, [row.code]: category }));
                }}>
                <option value="">A revisar</option>
                {categoryEntries.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
              </select>
            </label>
          </li>)}
        </ul>
        <p aria-live="polite">{review.pending ? `Rubricas a revisar: ${review.pending}.` : 'Todas as rubricas foram categorizadas nesta prévia.'}</p>
        {!!review.subtotals.length && <dl aria-label="Descontos em folha por categoria" className="space-y-1">
          {review.subtotals.map(([category, subtotal]) => <div key={category} className="flex justify-between gap-2">
            <dt>{deductionCategories[category]}</dt><dd className="tabular-nums">{format(subtotal)}</dd>
          </div>)}
        </dl>}
        {!!review.subtotals.length && <button type="button" onClick={() => setChoices({})}
          className={moduleSecondaryButton}>Limpar categorias</button>}
      </>}
  </fieldset>;
}
