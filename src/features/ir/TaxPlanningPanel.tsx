import PaymentScenario from './PaymentScenario';
import { useEffect, useId, useMemo, useState } from 'react';
import { Lightbulb } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import type { AnnualInput } from './tax/taxEngine';
import { planTaxes, type DependentCandidate, type PlanRecommendation, type PlanStatus } from './tax/taxPlanning';

type CandidateField = 'taxable' | 'other' | 'withholding' | 'official' | 'health' | 'education';

const CANDIDATE_LABELS: Record<CandidateField, string> = {
  taxable: 'Rendimentos tributáveis da pessoa no ano',
  other: 'Outros rendimentos da pessoa no ano, inclusive isentos e 13º',
  withholding: 'Imposto retido da pessoa',
  official: 'Previdência oficial da pessoa (INSS)',
  health: 'Despesas médicas da pessoa',
  education: 'Instrução da pessoa',
};

const STATUS_LABEL: Record<PlanStatus, string> = {
  ELIGIBLE: 'Recomendado',
  NO_BENEFIT: 'Sem ganho',
  NEEDS_DATA: 'Falta dado',
  NOT_SUPPORTED: 'Não suportado',
};

const EMPTY: Record<CandidateField, string> = { taxable: '', other: '', withholding: '', official: '', health: '', education: '' };

const brasiliaYear = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: 'America/Sao_Paulo' });

export function useBrasiliaYear(asOf?: Date) {
  const [year, setYear] = useState(() => Number(brasiliaYear.format(new Date())));
  useEffect(() => {
    if (asOf) return;
    const refresh = () => setYear(Number(brasiliaYear.format(new Date())));
    refresh();
    const interval = window.setInterval(refresh, 60_000);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', refresh);
    };
  }, [asOf]);
  return asOf ? Number(brasiliaYear.format(asOf)) : year;
}

/** Planejamento tributário sobre os mesmos valores do ajuste anual (TX01 lote 4). */
export default function TaxPlanningPanel({ input, asOf }: { input: AnnualInput; asOf?: Date }) {
  const title = useId();
  const yearNow = useBrasiliaYear(asOf);
  const isPastYear = input.calendarYear < yearNow;
  const isCurrentYear = input.calendarYear === yearNow;
  const [name, setName] = useState('');
  const [fields, setFields] = useState(EMPTY);
  const [compare, setCompare] = useState(false);

  const [confirmedFor, setConfirmedFor] = useState<AnnualInput | null>(null);
  const confirmed = confirmedFor === input;

  // Receita Federal, Perguntas e Respostas IRPF 2026, pergunta 338.
  const reviewInss = parseBRLToCents(fields.taxable.trim()) === 0 && fields.taxable.trim() !== '' &&
    (parseBRLToCents(fields.official.trim()) ?? 0) > 0;

  const candidate = useMemo((): { value: DependentCandidate | null; errors: string[] } => {
    if (!compare) return { value: null, errors: [] };
    const errors: string[] = [];
    const money = (f: CandidateField) => {
      const raw = fields[f].trim();
      if (!raw) return 0;
      const v = parseBRLToCents(raw);
      if (v === null) { errors.push(CANDIDATE_LABELS[f]); return 0; }
      return v;
    };
    const value: DependentCandidate = {
      label: name.trim() || 'Pessoa comparada',
      taxableIncomeCents: money('taxable'), otherIncomeCents: money('other'), withholdingCents: money('withholding'),
      officialPensionCents: money('official'), healthCents: money('health'), educationCents: money('education'),
    };
    return { value: reviewInss || errors.length || !fields.taxable.trim() || !fields.other.trim() || !confirmed ? null : value, errors };
  }, [compare, fields, name, confirmed, reviewInss]);

  const recs = useMemo(
    () => planTaxes({ base: input, ...(candidate.value ? { dependentCandidates: [candidate.value] } : {}) }),
    [input, candidate.value],
  );
  const beforeYearEnd = recs.filter(r => isCurrentYear && r.deadline && r.status === 'ELIGIBLE');

  const box = 'mt-1 block w-full min-h-11 rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2 text-sm text-quantum-fg focus:ring-2 focus:ring-quantum-accent focus:outline-none';

  return (
    <section aria-labelledby={title} className="space-y-3 border-t border-quantum-border pt-4">
      <header className="flex items-start gap-3">
        <Lightbulb className="mt-0.5 h-5 w-5 flex-shrink-0 text-quantum-accent" aria-hidden="true" />
        <div>
          <h3 id={title} className="text-base font-semibold text-quantum-fg">Planejamento tributário</h3>
          <p className="mt-1 text-sm text-quantum-fgMuted">
            Comparações feitas pelo motor de regras com os valores acima, cada uma com a lei que a fundamenta.
            Só use valores reais e comprováveis. Não substitui a orientação de um contador.
          </p>
        </div>
      </header>

      <PaymentScenario key={[input.calendarYear, input.dependents].join("-")} input={input} box={box} historical={isPastYear} />

      {isPastYear && <p className="text-sm text-quantum-fgMuted">Ano encerrado. Os cenários são históricos; um pagamento de agora não entra neste ajuste.</p>}

      {beforeYearEnd.length > 0 && (
        <p className="rounded-lg border border-quantum-accent/40 p-3 text-sm text-quantum-fg">
          <strong>Antes de 31/12:</strong> {beforeYearEnd.map(r => r.title.replace(/ até 31\/12$/, '')).join('; ')}.
          O fim do ano-calendário não é o prazo de processamento da instituição. Confirme a data e o canal aceitos antes de pagar.
        </p>
      )}

      <ul className="space-y-3">
        {recs.map(r => <Recommendation key={r.id} rec={r} historical={isPastYear} actionable={isCurrentYear} />)}
      </ul>

      <details open={compare} onToggle={e => setCompare((e.currentTarget as HTMLDetailsElement).open)}>
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-quantum-accent">
          Comparar: incluir uma pessoa como dependente ou cada um declarar separado
        </summary>
        <div className="mt-2 grid grid-cols-1 gap-3 sm:grid-cols-2">
          <label className="block text-sm text-quantum-fgMuted">
            Quem (só para identificar aqui)
            <input className={box} autoComplete="off" value={name} onChange={e => { setConfirmedFor(null); setName(e.target.value); }} />
          </label>
          {(Object.keys(CANDIDATE_LABELS) as CandidateField[]).map(f => (
            <label key={f} className="block text-sm text-quantum-fgMuted">
              {CANDIDATE_LABELS[f]}
              <input
                inputMode="decimal" autoComplete="off" placeholder="0,00" className={box}
                value={fields[f]} onChange={e => {
                  const amount = e.target.value;
                  setConfirmedFor(null);
                  setFields(v => ({ ...v, [f]: amount }));
                }}
              />
            </label>
          ))}
        </div>
        <p className="mt-2 text-sm text-quantum-fgMuted">
          Preencha os dois campos de renda, mesmo quando o valor for zero. Não repita valores. Outros rendimentos entram só na triagem de altas rendas. Os demais campos vazios contam como zero.
          Mesmo sem faturamento do MEI ou sem lucro, confira as outras rendas. Se a pessoa já está na sua lista de dependentes, não a inclua aqui de novo. Se faltarem comprovantes, deixe a confirmação desmarcada.
        </p>
        {reviewInss && (
          <p role="alert" className="mt-2 text-sm text-[var(--q-badge-warning-fg)]">
            Sem renda tributável dessa pessoa, o INSS dela não reduz seu imposto. Deixe o campo de INSS dela em branco ou corrija a renda para comparar.
          </p>
        )}
        <label className="mt-2 flex min-h-11 items-center gap-2 text-sm">
          <input type="checkbox" checked={confirmed} disabled={reviewInss || !fields.taxable.trim() || !fields.other.trim() || candidate.errors.length > 0}
            onChange={e => setConfirmedFor(e.target.checked ? input : null)} />
          Conferi a elegibilidade e os comprovantes de todas as rendas e despesas, inclusive do MEI quando houver. A pessoa ainda não está incluída no ajuste nem em outra declaração.
        </label>
        {candidate.errors.length > 0 && (
          <p role="alert" className="mt-2 text-sm text-[var(--q-badge-danger-fg)]">
            Valor inválido em: {candidate.errors.join(', ')}. Use o formato 1.234,56.
          </p>
        )}
      </details>
    </section>
  );
}

function Recommendation({ rec, historical, actionable }: { rec: PlanRecommendation; historical: boolean; actionable: boolean }) {
  const historicPayment = Boolean(rec.deadline && historical);
  const title = rec.deadline && !actionable ? rec.title.replace(/ até 31\/12$/, '') : rec.title;
  const tone = rec.status === 'ELIGIBLE' ? 'text-quantum-accent' : rec.status === 'NEEDS_DATA' ? 'text-[var(--q-badge-warning-fg)]' : 'text-quantum-fgMuted';
  return (
    <li className="rounded-lg border border-quantum-border p-3">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-sm font-semibold text-quantum-fg">{title}</p>
        <span className={`text-xs font-medium ${tone}`}>{historicPayment ? 'Cenário histórico' : rec.id === 'pgbl' && rec.status === 'ELIGIBLE' ? 'Diferimento possível' : STATUS_LABEL[rec.status]}</span>
      </div>
      {rec.status === 'ELIGIBLE' && (
        <dl className="mt-2 grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
          <div><dt className="text-xs text-quantum-fgMuted">Imposto a menos</dt><dd className="font-medium text-quantum-fg">{formatBRL(rec.savingsCents)}</dd></div>
          {rec.outlayCents > 0 && <div><dt className="text-xs text-quantum-fgMuted">Desembolso</dt><dd className="font-medium text-quantum-fg">{formatBRL(rec.outlayCents)}</dd></div>}
          {rec.deadline && actionable && <div><dt className="text-xs text-quantum-fgMuted">Fim do ano-calendário</dt><dd className="font-medium text-quantum-fg">{rec.deadline.split('-').reverse().join('/')}</dd></div>}
        </dl>
      )}
      {rec.id === 'pgbl' && rec.status === 'ELIGIBLE' && rec.outlayCents > 0 && (
        <p className="mt-2 text-sm">
          Aporte menos a redução estimada do imposto no ajuste: {formatBRL(rec.outlayCents - rec.savingsCents)}.
          O desembolso na data do aporte é integral. Essa diferença não inclui taxas nem a tributação no resgate.
        </p>
      )}
      <p className="mt-2 text-sm text-quantum-fgMuted">{rec.explanation}</p>
      {rec.cautions.length > 0 && (
        <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-quantum-fgMuted">
          {rec.cautions.map(c => <li key={c}>{c}</li>)}
        </ul>
      )}
      {rec.references.length > 0 && <p className="mt-2 text-xs text-quantum-fgMuted">
        Fundamento:{' '}
        {rec.references.map((ref, i) => (
          <span key={ref.norm + ref.provision}>
            {i > 0 && '; '}
            <a className="underline" href={ref.url} target="_blank" rel="noreferrer noopener">{ref.norm}, {ref.provision}</a>
          </span>
        ))}
      </p>}
    </li>
  );
}
