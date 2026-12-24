import { useMemo } from 'react';
import { ClipboardList } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import type { AnnualInput, AnnualResult } from './tax/taxEngine';
import type { PayerIncome } from './tax/payers';
import { buildFilingGuide } from './tax/filingGuide';

/** Guia de preenchimento ficha a ficha com os valores da simulação (TX01 lote 5). */
export default function FilingGuidePanel({ input, result, payers }: { input: AnnualInput; result: AnnualResult | null; payers?: readonly PayerIncome[] }) {
  const guide = useMemo(() => buildFilingGuide(input, result, payers), [input, result, payers]);
  return (
    <details className="border-t border-quantum-border pt-4">
      <summary className="flex min-h-11 cursor-pointer items-center gap-2 py-2 text-sm font-medium text-quantum-accent">
        <ClipboardList className="h-4 w-4" aria-hidden="true" />
        Guia de preenchimento da declaração, ficha a ficha
      </summary>
      <div className="mt-2 space-y-4">
        <p className="text-sm text-quantum-fgMuted">{guide.disclaimer}</p>
        {guide.sections.map(s => (
          <section key={s.ficha} aria-label={s.ficha} className="rounded-lg border border-quantum-border p-3">
            <h4 className="text-sm font-semibold text-quantum-fg">Ficha “{s.ficha}”</h4>
            <dl className="mt-2 space-y-2 text-sm">
              {s.fields.map(f => (
                <div key={f.field} className="flex flex-wrap items-baseline justify-between gap-x-3">
                  <dt className="text-quantum-fg">
                    {f.field}
                    <span className="block text-xs text-quantum-fgMuted">Fonte: {f.source}</span>
                  </dt>
                  {f.valueCents !== null && <dd className="font-medium text-quantum-fg">{formatBRL(f.valueCents)}</dd>}
                </div>
              ))}
            </dl>
            {s.checks.length > 0 && (
              <ul className="mt-2 list-disc space-y-1 pl-5 text-xs">
                {s.checks.map(c => (
                  <li key={c.text} className={c.level === 'warning' ? 'text-[var(--q-badge-warning-fg)]' : 'text-quantum-fgMuted'}>{c.text}</li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </details>
  );
}
