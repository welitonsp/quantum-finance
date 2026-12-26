import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';

// Lei 8.212/1991, art. 21, § 2º, II, a. Referências em centavos por competência.
// O planejamento não fornece valores ao ajuste anual nem ao cadastro do dependente.
const rates = [
  { year: 2026, cents: 8_105, source: 'https://www.gov.br/inss/pt-br/direitos-e-deveres/inscricao-e-contribuicao/tabela-de-contribuicao-mensal' },
  { year: 2027, cents: 8_715, source: 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2026/decreto/d13219.htm' },
] as const;
const months = rates.flatMap(rate => Array.from({ length: 12 }, (_, i) => ({
  ...rate, label: String(i + 1).padStart(2, '0') + '/' + rate.year,
})));

export default function MeiContributionPlan({ year }: { year: 2026 | 2027 }) {
  const first = months.findIndex(m => m.year === year);
  const [start, setStart] = useState(first);
  const [end, setEnd] = useState(first + 11);
  const period = months.slice(start, end + 1);
  const total = period.reduce((sum, month) => sum + month.cents, 0);
  const select = 'mt-1 block min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-card px-2 text-quantum-fg';

  return (
    <details className="rounded-xl border border-quantum-border px-3 text-sm">
      <summary className="min-h-11 cursor-pointer py-3 font-medium text-quantum-accent">
        Planejar INSS de dependente MEI
      </summary>
      <div className="space-y-3 pb-3 text-quantum-fgMuted">
        <p>Previsão para um MEI comum, com 5% do salário mínimo. Exclui ICMS, ISS e encargos por atraso. Não se aplica ao MEI caminhoneiro.</p>
        <div className="grid grid-cols-2 gap-3">
          <label>De
            <select aria-label="Competência inicial do MEI" className={select} value={start} onChange={e => {
              const next = Number(e.target.value);
              setStart(next);
              setEnd(Math.max(next, end));
            }}>
              {months.map((m, i) => <option key={m.label} value={i}>{m.label}</option>)}
            </select>
          </label>
          <label>Até
            <select aria-label="Competência final do MEI" className={select} value={end} onChange={e => setEnd(Number(e.target.value))}>
              {months.map((m, i) => <option key={m.label} value={i} disabled={i < start}>{m.label}</option>)}
            </select>
          </label>
        </div>
        <div aria-live="polite" aria-atomic="true" className="space-y-1 tabular-nums">
          {rates.map(rate => {
            const count = period.filter(m => m.year === rate.year).length;
            return count > 0 && (
              <div key={rate.year} className="flex flex-wrap justify-between gap-x-2">
                <span>{rate.year} · {count} × {formatBRL(rate.cents)}</span>
                <span>{formatBRL(count * rate.cents)}</span>
              </div>
            );
          })}
          <p className="flex flex-wrap justify-between gap-x-2 font-semibold text-quantum-fg">
            <span>INSS previsto</span><span>{formatBRL(total)}</span>
          </p>
        </div>
        <p>O período segue os meses de referência do DAS. A previsão não altera o IRPF nem comprova pagamento. Confira os comprovantes e a elegibilidade antes de informar qualquer dedução.</p>
        <div className="flex flex-wrap gap-x-4 text-quantum-accent underline">
          {rates.map(rate => <a key={rate.year} href={rate.source} target="_blank" rel="noopener noreferrer">
            {rate.year === 2026 ? 'Tabela do INSS 2026' : 'Decreto 13.219/2026'}
          </a>)}
        </div>
      </div>
    </details>
  );
}
