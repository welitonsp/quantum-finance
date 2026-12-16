import { useEffect, useId, useMemo, useState } from 'react';
import { Calculator, ChevronDown, ChevronUp } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import { computeAnnualAdjustment, type AnnualInput, type AnnualOption } from './tax/taxEngine';
import { rememberTaxSimulation, snapshotFromResult } from './tax/taxChat';
import { rulesFor } from './tax/rules2026';
import TaxPlanningPanel from './TaxPlanningPanel';
import FilingGuidePanel from './FilingGuidePanel';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';

type MoneyField =
  | 'taxable' | 'withholding' | 'prepayments' | 'official' | 'private' | 'health' | 'alimony'
  | 'decimo' | 'decimoWithholding';

const LABELS: Record<MoneyField, string> = {
  taxable: 'Rendimentos tributáveis no ano (sem o 13º)',
  withholding: 'Imposto retido na fonte (sem o do 13º)',
  prepayments: 'Carnê-Leão e outros pagamentos já feitos',
  official: 'Previdência oficial',
  private: 'Previdência complementar',
  health: 'Despesas médicas e plano de saúde',
  alimony: 'Pensão alimentícia judicial',
  decimo: '13º salário',
  decimoWithholding: 'Imposto retido sobre o 13º',
};

/** Ano usado quando a pessoa preenche à mão; com a ficha, vale o ano dela. */
const DEFAULT_YEAR = 2026;

const toText = (cents: number | undefined) =>
  cents ? formatBRL(cents).replace(/^R\$\s?/, '').replace(/\s/g, '') : '';

function initialFields(prefill?: PayrollTaxPrefill): Record<MoneyField, string> {
  const i = prefill?.input;
  return {
    taxable: toText(i?.taxableIncomeCents), withholding: toText(i?.withholdingCents), prepayments: toText(i?.prepaymentsCents),
    official: toText(i?.officialPensionCents), private: toText(i?.privatePensionCents), health: toText(i?.healthCents),
    alimony: toText(i?.alimonyCents), decimo: toText(i?.exclusive?.decimoCents),
    decimoWithholding: toText(i?.exclusive?.decimoWithholdingCents),
  };
}

export default function AnnualAdjustmentPanel({ prefill, uid = '' }: { prefill?: PayrollTaxPrefill; uid?: string }) {
  const title = useId();
  const calendarYear = prefill?.input.calendarYear ?? DEFAULT_YEAR;
  const hasRules = rulesFor(calendarYear) !== null;
  const [fields, setFields] = useState(() => initialFields(prefill));
  const [dependents, setDependents] = useState('0');
  const [education, setEducation] = useState<string[]>(['']);
  const [showTrace, setShowTrace] = useState(false);
  const [optionalOpen] = useState(() =>
    (['alimony', 'private', 'prepayments', 'decimo', 'decimoWithholding'] as const).some(f => fields[f] !== ''));

  const parsed = useMemo(() => {
    const errors: string[] = [];
    const money = (field: MoneyField) => {
      const raw = fields[field].trim();
      if (!raw) return 0;
      const value = parseBRLToCents(raw);
      if (value === null) { errors.push(LABELS[field]); return 0; }
      return value;
    };
    const deps = /^\d{1,2}$/.test(dependents.trim()) ? Number(dependents.trim()) : null;
    if (deps === null) errors.push('Número de dependentes');
    const educationCents = education.slice(0, (deps ?? 0) + 1).map((raw, i) => {
      if (!raw.trim()) return 0;
      const value = parseBRLToCents(raw);
      if (value === null) { errors.push(i === 0 ? 'Instrução do titular' : `Instrução do dependente ${i}`); return 0; }
      return value;
    });
    const input: AnnualInput = {
      calendarYear,
      taxableIncomeCents: money('taxable'), withholdingCents: money('withholding'), prepaymentsCents: money('prepayments'),
      officialPensionCents: money('official'), privatePensionCents: money('private'), healthCents: money('health'),
      alimonyCents: money('alimony'), dependents: deps ?? 0, educationByPersonCents: educationCents,
      exclusive: { decimoCents: money('decimo'), decimoWithholdingCents: money('decimoWithholding') },
    };
    return { input, errors };
  }, [fields, dependents, education, calendarYear]);

  const result = useMemo(
    () => (hasRules && parsed.errors.length === 0 && parsed.input.taxableIncomeCents > 0 ? computeAnnualAdjustment(parsed.input) : null),
    [parsed, hasRules],
  );
  // Itens da ficha ainda a revisar também deixam o resultado parcial.
  const partial = result?.status === 'partial' || (prefill?.missingData.length ?? 0) > 0;
  const prefillMissing = prefill?.missingData.length ?? 0;
  // Deixa o resultado do motor disponível para o chat da Quantum AI (só em memória).
  useEffect(() => {
    const snapshot = result ? snapshotFromResult(result) : null;
    rememberTaxSimulation(uid, snapshot ? { ...snapshot, missingCount: snapshot.missingCount + prefillMissing } : null);
  }, [uid, result, prefillMissing]);
  const missing = [...(prefill?.missingData ?? []), ...(result?.missingData ?? [])];
  const depCount = parsed.input.dependents ?? 0;

  const input = 'mt-1 block w-full min-h-11 rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2 text-sm text-quantum-fg focus:ring-2 focus:ring-quantum-accent focus:outline-none';
  const moneyInput = (field: MoneyField) => (
    <label key={field} className="block text-sm text-quantum-fgMuted">
      {LABELS[field]}
      <input
        inputMode="decimal" autoComplete="off" placeholder="0,00" className={input}
        value={fields[field]} onChange={e => setFields(f => ({ ...f, [field]: e.target.value }))}
      />
    </label>
  );

  return (
    <section aria-labelledby={title} className="space-y-4 rounded-xl border border-quantum-border bg-quantum-card p-4">
      <header className="flex items-start gap-3">
        <Calculator className="mt-0.5 h-5 w-5 flex-shrink-0 text-quantum-accent" aria-hidden="true" />
        <div>
          <h2 id={title} className="text-base font-semibold text-quantum-fg">Ajuste anual {calendarYear} (declaração de {calendarYear + 1})</h2>
          <p className="mt-1 text-sm text-quantum-fgMuted">
            Simulação pela tabela e pelos redutores da Lei 15.270/2025, comparando declaração completa e simplificada.
            É orientação: confira com o informe de rendimentos e com o programa da Receita. Nada aqui é salvo nem vira lançamento.
          </p>
          {prefill && <p className="mt-1 text-sm text-quantum-accent">Valores preenchidos pela ficha anual da Remuneração. Confira antes de usar.</p>}
        </div>
      </header>

      {parsed.errors.length > 0 && (
        <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">
          Valor inválido em: {parsed.errors.join(', ')}. Use o formato 1.234,56.
        </p>
      )}

      {!hasRules && (
        <p role="alert" className="text-sm text-[var(--q-badge-warning-fg)]">
          A ficha é de {calendarYear}, e o Quantum ainda não tem a tabela do Imposto de Renda desse ano.
          Por isso não há simulação: os valores abaixo ficam só para conferência.
        </p>
      )}

      {result && result.status === 'blocked' && (
        <p role="status" className="text-sm text-[var(--q-badge-warning-fg)]">{result.warnings.join(' ')}</p>
      )}

      {result && result.best && result.complete && result.simplified && (
        <div className="space-y-3" aria-live="polite">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Figure label="Imposto devido no ano" value={formatBRL(result.best.assessedTaxCents)} />
            <Figure label="Já pago (retido e antecipado)" value={formatBRL(result.eligibleWithholdingCents + result.eligiblePrepaymentsCents)} />
            {result.projectedRefundCents > 0
              ? <Figure label="Restituição estimada" value={formatBRL(result.projectedRefundCents)} tone="good" />
              : <Figure label="Imposto a pagar estimado" value={formatBRL(result.projectedTaxDueCents)} tone={result.projectedTaxDueCents > 0 ? 'bad' : 'neutral'} />}
          </div>
          <p className="text-sm text-quantum-fg">
            Modalidade mais vantajosa: <strong>{result.best.model === 'complete' ? 'completa' : 'simplificada'}</strong>
            {' '}(completa {formatBRL(result.complete.assessedTaxCents)} · simplificada {formatBRL(result.simplified.assessedTaxCents)}).
          </p>
          {partial && <p className="text-sm text-[var(--q-badge-warning-fg)]">Resultado parcial.</p>}
          {missing.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-sm text-[var(--q-badge-warning-fg)]">
              {missing.map(m => <li key={m}>{m}</li>)}
            </ul>
          )}
          {result.warnings.length > 0 && (
            <ul className="list-disc space-y-1 pl-5 text-xs text-quantum-fgMuted">
              {result.warnings.map(w => <li key={w}>{w}</li>)}
            </ul>
          )}
          <button
            type="button" className="flex min-h-11 items-center gap-2 text-sm font-medium text-quantum-accent"
            aria-expanded={showTrace} onClick={() => setShowTrace(v => !v)}
          >
            Memória de cálculo {showTrace ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {showTrace && (
            <div className="space-y-3">
              <Trace option={result.best} />
              <ul className="space-y-1 text-xs text-quantum-fgMuted">
                {result.legalReferences.map(r => (
                  <li key={r.ruleId}>
                    <a className="underline" href={r.url} target="_blank" rel="noreferrer noopener">{r.norm}, {r.provision}</a>
                    {' '}· verificado em {r.verifiedOn.split('-').reverse().join('/')}
                  </li>
                ))}
              </ul>
            </div>
          )}
          <TaxPlanningPanel input={parsed.input} />
          <FilingGuidePanel input={parsed.input} result={result} />
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {(['taxable', 'withholding', 'official', 'health'] as const).map(moneyInput)}
        <label className="block text-sm text-quantum-fgMuted">
          Dependentes
          <input
            inputMode="numeric" className={input} value={dependents}
            onChange={e => setDependents(e.target.value)}
          />
        </label>
      </div>

      <details className="space-y-3" open={optionalOpen}>
        <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium text-quantum-accent">Outras deduções, 13º e pagamentos antecipados</summary>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
          {(['alimony', 'private', 'prepayments', 'decimo', 'decimoWithholding'] as const).map(moneyInput)}
        </div>

      <fieldset className="mt-3 space-y-2">
        <legend className="text-sm font-medium text-quantum-fg">Instrução por pessoa (teto legal aplicado a cada uma)</legend>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          {Array.from({ length: Math.min(depCount, 99) + 1 }, (_, i) => (
            <label key={i} className="block text-sm text-quantum-fgMuted">
              {i === 0 ? 'Titular' : `Dependente ${i}`}
              <input
                inputMode="decimal" placeholder="0,00" className={input} value={education[i] ?? ''}
                onChange={e => setEducation(list => { const next = [...list]; next[i] = e.target.value; return next; })}
              />
            </label>
          ))}
        </div>
      </fieldset>
      </details>

    </section>
  );
}

function Figure({ label, value, tone = 'neutral' }: { label: string; value: string; tone?: 'good' | 'bad' | 'neutral' }) {
  const color = tone === 'good' ? 'text-quantum-accent' : tone === 'bad' ? 'text-[var(--q-badge-danger-fg)]' : 'text-quantum-fg';
  return (
    <div className="rounded-lg border border-quantum-border p-3">
      <p className="text-xs text-quantum-fgMuted">{label}</p>
      <p className={`mt-1 text-xl font-semibold ${color}`}>{value}</p>
    </div>
  );
}

function Trace({ option }: { option: AnnualOption }) {
  return (
    <table className="w-full text-sm">
      <caption className="sr-only">Memória de cálculo da declaração {option.model === 'complete' ? 'completa' : 'simplificada'}</caption>
      <tbody className="divide-y divide-quantum-border">
        {option.calculationTrace.map((t, i) => (
          <tr key={i}>
            <th scope="row" className="py-2 pr-3 text-left font-normal text-quantum-fg">
              {t.step}
              <span className="block text-xs text-quantum-fgMuted">{t.detail}</span>
            </th>
            <td className="py-2 text-right font-medium text-quantum-fg">{formatBRL(t.valueCents)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
