import './annualLayout.css';
import { annualMemory, type ForecastBasis } from './tax/annualMemory';
import { projectPayroll } from './tax/payrollForecast';
import MeiContributionPlan from './MeiContributionPlan';
import DependentCount from './DependentCount';
import FamilyReview, { type ConfirmedExpenses } from './FamilyReview';
import type { AllTransactionsState } from '../../hooks/useAllTransactions';
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import { CalendarDays, ChevronDown, ChevronUp, FileText, Upload, PenLine, Wallet, Users, SlidersHorizontal, Files, Calculator } from 'lucide-react';
import { formatBRL } from '../../shared/types/money';
import { parseBRLToCents } from '../transactions/transactionGroupUtils';
import { computeAnnualAdjustment, type AnnualInput, type AnnualResult, type AnnualOption } from './tax/taxEngine';
import { rememberTaxSimulation, snapshotFromResult } from './tax/taxChat';
import { DEFAULT_IR_CALENDAR_YEAR, IR_CALENDAR_YEARS, RULES_CHECKED_ON, rulesFor } from './tax/rules2026';
import TaxPlanningPanel from './TaxPlanningPanel';
import TaxNextSteps from './TaxNextSteps';
import FilingGuidePanel from './FilingGuidePanel';
import IncomeStatements from './IncomeStatements';
import ExtraPayers, { canAddPayer, newPayer, PAYER_LABELS, type ExtraPayer, type PayerMoneyField } from './ExtraPayers';
import { payerLabel, sumPayers, type PayerIncome, type PayerTotals } from './tax/payers';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';

type MoneyField =
  | 'taxable' | 'withholding' | 'prepayments' | 'official' | 'private' | 'health' | 'alimony'
  | 'otherIncome' | 'excluded' | 'definitiveTax' | 'dividendTax' | 'decimo' | 'decimoWithholding' | 'retire65' | 'retire65Decimo';

const LABELS: Record<MoneyField, string> = {
  taxable: 'Rendimentos tributáveis no ano (sem o 13º)',
  withholding: 'Imposto retido na fonte (sem o do 13º)',
  prepayments: 'Carnê-Leão e outros pagamentos já feitos',
  official: 'Previdência oficial',
  private: 'Previdência complementar',
  health: 'Despesas médicas e plano de saúde',
  alimony: 'Pensão alimentícia judicial',
  otherIncome: 'Outros rendimentos isentos ou exclusivos (sem o 13º e sem valores já informados)',
  excluded: 'Desses outros rendimentos, quanto a lei deixa fora',
  definitiveTax: 'Imposto já pago só na fonte ou em definitivo sobre os demais (sem o do 13º)',
  dividendTax: 'Retenção de 10% sobre dividendos',
  decimo: '13º salário',
  decimoWithholding: 'Imposto retido sobre o 13º',
  retire65: 'Proventos de aposentadoria, pensão, reserva ou reforma a partir do mês dos 65 anos (sem o 13º)',
  retire65Decimo: '13º desses proventos',
};

const toText = (cents: number | undefined) =>
  cents ? formatBRL(cents).replace(/^R\$\s?/, '').replace(/\s/g, '') : '';

/** Como toText, mas zero aparece: no informe, 0,00 é um valor conferido. */
const toField = (cents: number) => toText(cents) || '0,00';

function initialFields(prefill?: PayrollTaxPrefill): Record<MoneyField, string> {
  const i = prefill?.input;
  return {
    otherIncome: toText(i?.otherIncomeCents), excluded: '', definitiveTax: '', dividendTax: '',
    taxable: toText(i?.taxableIncomeCents), withholding: toText(i?.withholdingCents), prepayments: toText(i?.prepaymentsCents),
    official: toText(i?.officialPensionCents), private: toText(i?.privatePensionCents), health: toText(i?.healthCents),
    alimony: toText(i?.alimonyCents), decimo: toText(i?.exclusive?.decimoCents),
    decimoWithholding: toText(i?.exclusive?.decimoWithholdingCents),
    retire65: toText(i?.retirement65?.incomeCents), retire65Decimo: toText(i?.retirement65?.decimoCents),
  };
}

interface AnnualProps {
  history?: AllTransactionsState;
  prefill?: PayrollTaxPrefill;
  uid?: string;
  syncDependents?: boolean;
  onReport?: () => void;
  onImport?: (file: File, year: number) => void;
}

export default function AnnualAdjustmentPanel(props: AnnualProps) {
  const { prefill, ...rest } = props;
  const sheetYear = prefill?.input.calendarYear;
  const [year, setYear] = useState(sheetYear ?? DEFAULT_IR_CALENDAR_YEAR);
  // Os valores da ficha só valem para o ano dela.
  return <AnnualForm key={JSON.stringify([props.uid, year])} {...rest} calendarYear={year} sheetYear={sheetYear} onYearChange={setYear}
    {...(prefill && sheetYear === year ? { prefill } : {})} />;
}

function AnnualForm({ history, prefill, onReport, onImport, uid = '', syncDependents = false, calendarYear, sheetYear, onYearChange }: AnnualProps & {
  calendarYear: number; sheetYear: number | undefined; onYearChange: (year: number) => void;
}) {
  const title = useId();
  const years = [...new Set([...IR_CALENDAR_YEARS, ...(sheetYear ? [sheetYear] : [])])].sort((a, b) => b - a);
  const hasRules = rulesFor(calendarYear) !== null;
  const [fields, setFields] = useState(() => initialFields(prefill));
  const [extraPayers, setExtraPayers] = useState<ExtraPayer[]>([]);
  const sync = syncDependents && Boolean(uid);
  const [dependents, setDependents] = useState(sync ? '' : '0');
  const [highIncomeChecked, setHighIncomeChecked] = useState(false);
  const [pensionBasis, setPensionBasis] = useState('unknown');
  const [months65, setMonths65] = useState(() => String(prefill?.input.retirement65?.months ?? 0));
  const [education, setEducation] = useState<string[]>(['']);
  const [showTrace, setShowTrace] = useState(false);
  const reviewScope = JSON.stringify([uid, calendarYear, dependents, fields.health, education]);
  const transactions = history?.transactions;
  const [bankReview, setBankReview] = useState<{
    scope: string; transactions: typeof transactions; totals: ConfirmedExpenses;
  }>();
  const applyBankReview = useCallback((totals: ConfirmedExpenses) => {
    setBankReview({ scope: reviewScope, transactions, totals });
  }, [reviewScope, transactions]);
  const bank = uid && history && !history.loading && !history.error &&
    bankReview?.scope === reviewScope && bankReview.transactions === transactions ? bankReview.totals : undefined;
  const [expenseReview, setExpenseReview] = useState<{
    scope: string; transactions: typeof transactions; count: number;
  }>();
  const reportExpenseReview = useCallback((count: number) => {
    setExpenseReview({ scope: reviewScope, transactions, count });
  }, [reviewScope, transactions]);
  const expensePending = uid && history && !history.loading && !history.error &&
    expenseReview?.scope === reviewScope && expenseReview.transactions === transactions ? expenseReview.count : 0;
  const [optionalOpen] = useState(() =>
    (['alimony', 'private', 'prepayments', 'otherIncome', 'decimo', 'decimoWithholding', 'retire65', 'retire65Decimo'] as const).some(f => fields[f] !== ''));

  const minimumLimit = rulesFor(calendarYear)?.annual.minimumTax?.aboveCents ?? null;
  const parsed = useMemo(() => {
    const errors: string[] = [];
    const money = (field: MoneyField) => {
      const raw = fields[field].trim();
      if (!raw) return 0;
      const value = parseBRLToCents(raw);
      if (value === null) { errors.push(LABELS[field]); return 0; }
      return value;
    };
    const payers: PayerIncome[] = [
      { name: '', taxableCents: money('taxable'), withholdingCents: money('withholding'), officialPensionCents: money('official'),
        decimoCents: money('decimo'), decimoWithholdingCents: money('decimoWithholding') },
      ...extraPayers.map((payer, i) => {
        const cents = (field: PayerMoneyField) => {
          const raw = payer[field].trim();
          if (!raw) return 0;
          const value = parseBRLToCents(raw);
          if (value === null) errors.push(`${payerLabel(i + 1, '')}, ${PAYER_LABELS[field]}`);
          return value ?? 0;
        };
        return { name: payer.name, taxableCents: cents('taxable'), withholdingCents: cents('withholding'),
          officialPensionCents: cents('official'), decimoCents: cents('decimo'), decimoWithholdingCents: cents('decimoWithholding') };
      }),
    ];
    const totals = sumPayers(payers);
    if (!totals) errors.push('Soma das fontes pagadoras');
    const deps = /^\d{1,2}$/.test(dependents) ? Number(dependents) : null;
    if (deps === null) errors.push('Número de dependentes');
    const educationCents = education.slice(0, (deps ?? 0) + 1).map((raw, i) => {
      if (!raw.trim()) return 0;
      const value = parseBRLToCents(raw);
      if (value === null) { errors.push(i === 0 ? 'Instrução do titular' : `Instrução do dependente ${i}`); return 0; }
      return value;
    });
    const months = /^\d{1,2}$/.test(months65.trim()) ? Number(months65.trim()) : null;
    if (months === null || months > 12) errors.push('Meses com direito aos 65 anos (0 a 12)');
    const r65 = money('retire65');
    const r65Decimo = money('retire65Decimo');
    if (totals && r65 > totals.taxableCents) errors.push(`${LABELS.retire65}: não pode passar dos rendimentos tributáveis`);
    if (totals && r65Decimo > totals.decimoCents) errors.push(`${LABELS.retire65Decimo}: não pode passar do 13º salário`);
    const health = money('health') + (bank?.health ?? 0);
    const instruction = Array.from({ length: (deps ?? 0) + 1 }, (_, i) =>
      (educationCents[i] ?? 0) + (bank?.education[i] ?? 0));
    if (!Number.isSafeInteger(health) || instruction.some(n => !Number.isSafeInteger(n))) {
      errors.push('Soma dos pagamentos do extrato');
    }
    const otherIncome = money('otherIncome');
    const excluded = money('excluded');
    if (highIncomeChecked && excluded > otherIncome) errors.push(`${LABELS.excluded}: não pode passar dos outros rendimentos`);
    const totalIncome = (totals?.taxableCents ?? 0) + otherIncome +
      (prefill?.input.unclassifiedIncomeCents ?? 0) + (totals?.decimoCents ?? 0);
    const dividendWithholdingCents = money('dividendTax');
    // A retenção isolada gera uma pendência. Acima do limite, continua obrigatória a conferência.
    const reviewDividend = minimumLimit !== null && totalIncome <= minimumLimit && dividendWithholdingCents > 0;
    const highIncome = highIncomeChecked
      ? { excludedIncomeCents: excluded, definitiveTaxCents: money('definitiveTax'), dividendWithholdingCents }
      : reviewDividend ? { excludedIncomeCents: 0, definitiveTaxCents: 0, dividendWithholdingCents } : null;
    const input: AnnualInput = {
      calendarYear,
      ...(highIncome ? { highIncome } : {}),
      otherIncomeCents: otherIncome, unclassifiedIncomeCents: prefill?.input.unclassifiedIncomeCents ?? 0,
      taxableIncomeCents: totals?.taxableCents ?? 0, withholdingCents: totals?.withholdingCents ?? 0, prepaymentsCents: money('prepayments'),
      contributesToOfficialPension: pensionBasis === 'contributor',
      receivesOfficialRetirementOrPension: pensionBasis === 'benefit',
      officialPensionCents: totals?.officialPensionCents ?? 0, privatePensionCents: money('private'), healthCents: health,
      alimonyCents: money('alimony'), dependents: deps ?? 0, educationByPersonCents: instruction,
      exclusive: { decimoCents: totals?.decimoCents ?? 0, decimoWithholdingCents: totals?.decimoWithholdingCents ?? 0 },
      ...(r65 > 0 || r65Decimo > 0 ? { retirement65: { incomeCents: r65, months: months !== null && months <= 12 ? months : 0, decimoCents: r65Decimo } } : {}),
    };
    return { input, payers, totals, totalIncome, errors: [...new Set(errors)] };
  }, [fields, extraPayers, dependents, education, calendarYear, months65, pensionBasis, highIncomeChecked, prefill, bank, minimumLimit]);

  const computed = useMemo(
    () => (hasRules && parsed.errors.length === 0 ? computeAnnualAdjustment(parsed.input) : null),
    [parsed, hasRules],
  );
  // Mesmo sem salário, a conferência de dividendos ou do mínimo pode produzir uma estimativa parcial.
  const hasOtherReview = parsed.totalIncome > 0 && computed?.status === 'partial' &&
    (Boolean(computed.best?.minimumTax) || (parsed.input.highIncome?.dividendWithholdingCents ?? 0) > 0);
  const result = parsed.input.taxableIncomeCents > 0 || hasOtherReview || computed?.status === 'blocked' ? computed : null;
  // A ficha traz uma fonte só: as outras contam quando a pessoa informa os valores delas.
  const filledExtras = extraPayers.filter(p => p.taxable.trim() !== '').length;
  const sheetMissing = [
    ...(prefill?.missingData ?? []),
    ...((prefill?.otherSources ?? 0) > filledExtras
      ? ['Somente a fonte selecionada na ficha foi incluída. Adicione as demais fontes no passo 1, pelos informes (0,00 se não houver tributáveis).'] : []),
  ];
  // Itens da ficha ainda a revisar também deixam o resultado parcial.
  const prefillMissing = sheetMissing.length;
  const partial = result?.status === 'partial' || prefillMissing > 0;
  // Deixa o resultado do motor disponível para o chat da Quantum AI (só em memória).
  const hasBankExpenses = Boolean(bank?.count);
  useEffect(() => {
    const snapshot = result ? snapshotFromResult(result) : null;
    rememberTaxSimulation(uid, snapshot ? { ...snapshot, status: prefillMissing ? 'partial' : snapshot.status, missingCount: snapshot.missingCount + prefillMissing } : null);
    // O chat não pode usar a seleção temporária depois que a tela for fechada.
    return hasBankExpenses ? () => rememberTaxSimulation(uid, null) : undefined;
  }, [uid, result, prefillMissing, hasBankExpenses]);
  // Os campos ficam à vista enquanto a soma passar do limite, também depois de calculado.
  // Campos preenchidos ainda podem gerar pendências após reduzir a renda.
  const showHighIncome = minimumLimit !== null && (parsed.totalIncome > minimumLimit || highIncomeChecked ||
    [fields.excluded, fields.definitiveTax].some(value => value !== ''));
  const minimum = result?.best?.minimumTax ?? null;
  const applyStatement = (target: number, values: PayerTotals) => {
    const text = {
      taxable: toField(values.taxableCents), withholding: toField(values.withholdingCents), official: toField(values.officialPensionCents),
      decimo: toField(values.decimoCents), decimoWithholding: toField(values.decimoWithholdingCents),
    };
    if (target === 0) setFields(f => ({ ...f, ...text }));
    else setExtraPayers(list => target < 0 ? [...list, { ...newPayer(list), ...text }] : list.map((p, i) => i === target - 1 ? { ...p, ...text } : p));
  };
  const missing = [...sheetMissing, ...(result?.missingData ?? [])];
  const visibleErrors = parsed.errors.filter(label => label !== 'Número de dependentes');
  const depCount = parsed.input.dependents ?? 0;

  const input = 'mt-1 block w-full min-h-11 rounded-lg border border-[var(--q-input-border)] bg-quantum-card px-3 py-2 text-base text-quantum-fg focus:ring-2 focus:ring-quantum-accent focus:outline-none';
  const moneyInput = (field: MoneyField) => (
    <label key={field} className="ir-amount flex min-w-0 flex-col justify-end text-sm font-medium text-quantum-fg">
      {LABELS[field]}
      <input
        id={`${title}-${field}`} inputMode="decimal" autoComplete="off" placeholder="0,00" className={`${input} text-right font-semibold tabular-nums`}
        value={fields[field]} onChange={e => setFields(f => ({ ...f, [field]: e.target.value }))}
      />
    </label>
  );

  return (
    <section aria-labelledby={title} className="ir-annual min-w-0 space-y-3 text-quantum-fg sm:space-y-5">
      <header className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
        <span aria-hidden="true" className="hidden text-3xl font-semibold tracking-tight lg:block">Simulação anual</span>
        <h2 id={title} className="sr-only">Ajuste anual {calendarYear} (declaração de {calendarYear + 1})</h2>
        <label className="relative mr-auto flex min-h-11 min-w-0 items-center gap-2 lg:ml-5">
          <CalendarDays aria-hidden="true" size={18} className="pointer-events-none absolute left-0 text-quantum-accent" />
          <span className="sr-only">Ano dos rendimentos</span>
          <select aria-label="Ano dos rendimentos" aria-describedby={`${title}-ano`} className="min-h-11 w-[6.5rem] appearance-none rounded-lg bg-transparent pl-6 pr-5 text-base font-semibold text-quantum-fg"
            value={calendarYear} onChange={e => onYearChange(Number(e.target.value))}>
            {years.map(y => <option className="bg-quantum-card" key={y} value={y}>{y}</option>)}
          </select>
          <ChevronDown size={16} aria-hidden="true" className="pointer-events-none absolute left-[4.5rem]" />
          <span aria-hidden="true" className="-ml-4 text-xs font-medium text-quantum-fgMuted">Declaração {calendarYear + 1}</span>
        </label>
        {onReport && (
          <button type="button" aria-controls="ir-report" aria-label="Informe de movimentações" onClick={onReport}
            className="flex min-h-11 items-center gap-1.5 text-sm font-semibold text-quantum-accent sm:rounded-xl sm:border sm:border-quantum-border sm:bg-quantum-card sm:px-3">
            <FileText size={16} aria-hidden="true" /> Informe<span className="hidden sm:inline"> de movimentações</span>
          </button>
        )}
        {onImport && <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl bg-quantum-accent px-3 text-sm font-semibold text-[var(--q-on-accent)] focus-within:outline focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-quantum-accent">
          <Upload size={17} aria-hidden="true" /> Importar ficha anual
          <input type="file" className="sr-only" accept=".pdf,application/pdf"
            aria-label="Importar ficha anual do RHNet em PDF" onChange={event => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) onImport(file, calendarYear);
            }} />
        </label>}
        <p id={`${title}-ano`} className={prefill || Object.values(fields).some(Boolean) || extraPayers.length || education.some(Boolean) || hasBankExpenses
          ? 'w-full text-xs text-quantum-fgMuted' : 'sr-only'}>Trocar o ano começa uma simulação nova.</p>
      </header>
      {prefill && <p className="text-sm text-quantum-accent">Confira os valores preenchidos pela ficha anual.</p>}

      {visibleErrors.length > 0 && (
        <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">
          Valor inválido em: {visibleErrors.join(', ')}. Use o formato 1.234,56.
        </p>
      )}

      {!hasRules && (
        <p role="alert" className="text-sm text-[var(--q-badge-warning-fg)]">
          {calendarYear > DEFAULT_IR_CALENDAR_YEAR
            ? `A Receita ainda não publicou a tabela do Imposto de Renda de ${calendarYear} (conferido em ${RULES_CHECKED_ON}). `
            : `O Quantum não tem a tabela do Imposto de Renda de ${calendarYear}. `}
          Por isso não há simulação, e as regras de outro ano não são usadas no lugar.
        </p>
      )}

      {(!result || !result.best) && missing.length > 0 && <ul id={`${title}-pendencias`} className="list-disc pl-5 text-sm">
        {missing.map(m => <li key={m}>{m}</li>)}
      </ul>}
      {result && result.status === 'blocked' && (
        <p role="status" className="text-sm text-[var(--q-badge-warning-fg)]">{result.warnings.join(' ')}</p>
      )}

      {showHighIncome && (
        <fieldset className="space-y-3 rounded-xl border border-quantum-border p-4">
          <legend className="px-1 text-sm font-semibold text-quantum-fg">Tributação mínima de altas rendas</legend>
          {parsed.errors.length === 0 && <details className="text-sm">
            <summary className="min-h-11 cursor-pointer py-3 font-medium">Revisar fontes e créditos antes de confirmar</summary>
            <p>Total para triagem antes das exclusões — {formatBRL(parsed.totalIncome)}. Confira cada informe, inclusive rendimentos exclusivos e isentos.</p>
            <p>Separe retenções de dividendos dos demais créditos. Confira o redutor com os demonstrativos da empresa e o programa da Receita. Não o desconte manualmente como crédito.</p>
          </details>}
          <p className="text-sm text-quantum-fgMuted">
            Informe apenas as exclusões previstas no artigo 16-A, § 1º, como rendimentos de poupança, LCI, LCA, CRI e CRA.
            Nem todo rendimento isento fica fora do mínimo. Confira as condições para ganhos de capital, indenizações
            e aposentadorias. Lucros cessantes não entram na exclusão por indenização.
          </p>
          <p className="text-sm text-quantum-fgMuted">
            Para lucros apurados até 2025, confira o prazo de aprovação pelo órgão competente e se o pagamento,
            crédito, emprego ou entrega ocorreu entre 2026 e 2028 conforme o ato de aprovação. Em caso de dúvida
            sobre o prazo, confirme a decisão judicial aplicável antes de excluir o valor.{' '}
            <a className="underline" href="https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/l15270.htm"
              target="_blank" rel="noopener noreferrer">Consultar a Lei 15.270/2025</a>
          </p>
          <p className="text-sm text-quantum-fgMuted">
            No campo de imposto pago, considere apenas rendimentos incluídos na base. Não repita o imposto do 13º
            nem a retenção sobre dividendos, que têm campos próprios.
          </p>
          <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
            {(['excluded', 'definitiveTax', 'dividendTax'] as const).map(moneyInput)}
          </div>
          <label className="flex min-h-11 items-center gap-2 text-sm text-quantum-fg">
            <input type="checkbox" checked={highIncomeChecked} onChange={e => setHighIncomeChecked(e.target.checked)} />
            Conferi o que fica fora e quero a estimativa
          </label>
          {minimum && (
            <p role="status" className="text-sm text-quantum-fg">
              Imposto mínimo <strong>{formatBRL(minimum.grossCents)}</strong> sobre {formatBRL(minimum.baseCents)}.
              {' '}{minimum.additionalCents > 0
                ? <>Complemento além do ajuste: <strong>{formatBRL(minimum.additionalCents)}</strong>.</>
                : 'O imposto que você já deve ou pagou cobre esse mínimo: não há complemento.'}
            </p>
          )}
          {highIncomeChecked && result?.best && !minimum && (
            <p role="status" className="text-sm text-quantum-fg">Sem o que fica fora, a soma não passa de {formatBRL(minimumLimit)}: não há tributação mínima.</p>
          )}
        </fieldset>
      )}

      {prefill?.incompleteYear && prefill.forecastHistory && prefill.forecastHistory.length > 0 && result?.status === 'complete' &&
        !extraPayers.length && !parsed.input.retirement65 && !parsed.input.highIncome &&
        <PayrollScenario key={JSON.stringify([prefill.forecastHistory, parsed.input])} rows={prefill.forecastHistory}
          current={parsed.input} inputClass={input} />}

      <div className="ir-layout grid items-start gap-4">
        <div className="ir-summary min-w-0 gap-4">
          {hasRules && !result && !prefill && !visibleErrors.length && !showHighIncome && (
            <div className="ir-start relative isolate overflow-hidden rounded-2xl bg-[#103f33] p-4 text-white sm:p-6">
              <svg aria-hidden="true" viewBox="0 0 200 180" className="pointer-events-none absolute -right-4 top-0 -z-10 h-full text-[#78d9ac]/20" fill="none" stroke="currentColor">
                {[36, 49, 62, 75, 88, 101, 114, 127, 140, 153].map(r => <circle key={r} cx="186" cy="16" r={r} />)}
              </svg>
              <div>
                <Calculator aria-hidden="true" className="mb-4 hidden rounded-xl bg-white/10 p-2 text-[#b2f6d3] lg:block" size={44} />
                <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">Vou pagar ou receber?</h3>
                <p className="mt-1 text-sm text-[#d0e8dc]">Importe a ficha anual ou informe a renda e o imposto retido.</p>
              </div>
              <div className="mt-1 flex">
                <button type="button" className="flex min-h-11 items-center gap-1.5 text-sm font-semibold" onClick={() => {
                  const field = document.getElementById(`${title}-taxable`);
                  const step = field?.closest('details');
                  if (step) step.open = true;
                  field?.focus();
                }}>
                  <PenLine size={16} aria-hidden="true" /> Digitar
                </button>
              </div>
            </div>
          )}

          {result && result.best && result.complete && result.simplified && (
            <div id={`${title}-saldo`} tabIndex={-1} aria-live="polite" className="scroll-mt-24 rounded-2xl bg-[#103f33] p-4 text-white sm:p-6">
              {prefill?.incompleteYear ? (
                <p className="text-sm font-medium">Ficha incompleta. Confira os meses pendentes antes de estimar quanto vai pagar ou receber. Os meses ausentes não foram projetados.</p>
              ) : (
              <div className="grid grid-cols-2 items-center gap-x-4 gap-y-4">
                {result.projectedRefundCents > 0
                  ? <Figure main label="Restituição estimada" value={formatBRL(result.projectedRefundCents)} tone="good" />
                  : <Figure main label="Imposto a pagar estimado" value={formatBRL(result.projectedTaxDueCents)} tone={result.projectedTaxDueCents > 0 ? 'bad' : 'neutral'} />}
                <Figure label="Imposto devido no ano" value={formatBRL(totalTax(result.best))} />
                <Figure label="Já pago (retido e antecipado)" value={formatBRL(result.eligibleWithholdingCents + result.eligiblePrepaymentsCents + (minimum ? minimum.additionalCents - minimum.balanceCents : 0))} />
              </div>
              )}
              {partial && <p className="mt-2 text-sm text-[#ffe3a8]"><span>Resultado parcial.</span> Veja as pendências no passo 4.</p>}
            </div>
          )}

          <div className="min-w-0 rounded-2xl border border-quantum-border bg-quantum-card">
            <TaxNextSteps
              key={expensePending > 0 ? 'despesas-pendentes' : 'despesas-conferidas'}
              year={calendarYear}
              hasRules={hasRules}
              result={result}
              input={parsed.input}
              missingCount={new Set(missing).size}
              detailsId={`${title}-pendencias`}
              expensePending={expensePending}
              expenseReviewId={`${title}-despesas`}
              pending={partial || Boolean(prefill?.incompleteYear) || visibleErrors.length > 0}
            />
            <details className="border-t border-quantum-border px-4 text-sm">
              <summary className="min-h-11 cursor-pointer py-3 font-medium">Como funciona</summary>
              <p className="max-w-prose pb-4 leading-relaxed text-quantum-fgMuted">
                {hasRules && `Comparamos a declaração completa e a simplificada pelas regras de ${calendarYear}. `}
                Confira o resultado com o informe e o programa da Receita. A simulação não cria lançamentos.
                Só a quantidade de dependentes pode ser salva na conta. As marcações do extrato valem só nesta tela. Confira data, beneficiário, comprovante e reembolsos.
              </p>
            </details>
          </div>
        </div>
        <div className="ir-fields grid min-w-0 gap-4">
          <div className="ir-primary grid min-w-0 items-start gap-4">
            <Step number={1} title="Renda e imposto já pago" hint="Totais do informe em reais, sem o 13º" open>
              <div className="grid grid-cols-1 gap-3">
                {(['taxable', 'withholding', 'official'] as const).map(moneyInput)}
              </div>
              {(parsed.input.officialPensionCents ?? 0) > 0 && (
                <details className="text-sm">
                  <summary className="min-h-11 cursor-pointer py-3 font-medium">Conferir descontos de previdência e SPSM</summary>
                  <p>Compare {formatBRL(parsed.input.officialPensionCents ?? 0)} com os informes de todas as fontes. Separe saúde, previdência complementar e parcelas do 13º antes de ajustar o total.</p>
                  <p>Se houver SPSM, peça a discriminação do custeio de inatividade e pensões. A orientação mensal não confirma o tratamento anual nem a elegibilidade ao PGBL. Revise antes de usar a estimativa.</p>
                  <a className="underline" href="https://normas.receita.fazenda.gov.br/sijut2consulta/anexoOutros.action?idArquivoBinario=73582" target="_blank" rel="noopener noreferrer">Receita Federal · SC Cosit 101/2024</a>
                </details>
              )}
              <ExtraPayers payers={extraPayers} onChange={setExtraPayers} totals={parsed.totals} inputClass={input} />
              <IncomeStatements year={calendarYear} payers={parsed.payers} canAdd={canAddPayer(extraPayers.length)} onUse={applyStatement} />
            </Step>

            <Step id={`${title}-despesas`} number={2} title="Dependentes e despesas médicas" hint="Confira dependentes, MEI, despesas de saúde e reembolsos" open>
              <DependentCount uid={uid} year={calendarYear} value={dependents} change={setDependents} sync={sync} />
              {(calendarYear === 2026 || calendarYear === 2027) && <MeiContributionPlan key={calendarYear} year={calendarYear} />}
              {moneyInput('health')}
              {history && <FamilyReview key={reviewScope} history={history} uid={uid} year={calendarYear}
                dependents={depCount} onPending={reportExpenseReview} payrollHealth={prefill?.input.healthCents ?? 0} {...(hasRules ? { onConfirmed: applyBankReview } : {})} />}
            </Step>
          </div>
          <Step number={3} title="Outras deduções, 13º e pagamentos antecipados" hint="Previdência complementar, pensão, educação e isenção aos 65 anos" open={optionalOpen}>
            <p className="mt-2 text-sm text-quantum-fgMuted">{calendarYear >= 2026 ? 'Outros rendimentos e o 13º só contam para a tributação mínima de altas rendas, acima de R$ 600.000,00 no ano.' : 'Outros rendimentos e o 13º não mudam o ajuste anual.'} Não repita valores incluídos nos tributáveis.{extraPayers.length > 0 && ' O 13º abaixo é só da Fonte 1.'}</p>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              {(['alimony', 'private', 'prepayments', 'otherIncome', 'decimo', 'decimoWithholding'] as const).map(moneyInput)}
              {minimumLimit !== null && !showHighIncome && moneyInput('dividendTax')}
            </div>

            <label className="mt-3 block text-sm text-quantum-fgMuted">
              Condição do titular para deduzir PGBL ou FAPI
              <select className={input} value={pensionBasis} onChange={e => setPensionBasis(e.target.value)}>
                <option value="unknown">Ainda não confirmei ou não se aplica</option>
                <option value="contributor">Contribuo para o RGPS ou RPPS e confirmo o mínimo exigido</option>
                <option value="benefit">Recebo aposentadoria ou pensão do RGPS ou RPPS</option>
              </select>
            </label>
            <p className="mt-1 text-xs text-quantum-fgMuted">
              Não inclua VGBL. Não use o valor de desconto no contracheque como única confirmação. Se houver apenas contribuição ao sistema de proteção militar, mantenha a condição sem confirmação até validar o enquadramento.
            </p>

          <fieldset className="mt-3 space-y-2">
            <legend className="text-sm font-medium text-quantum-fg">Aposentadoria, pensão, reserva remunerada ou reforma (65 anos ou mais)</legend>
            <p className="text-xs text-quantum-fgMuted">
              Só esses proventos, a partir do mês em que completou 65 anos: até R$ 1.903,98 por mês ficam fora dos tributáveis, e o 13º tem parcela própria de até R$ 1.903,98
              (Lei 7.713/1988, art. 6º, XV; RIR/2018, arts. 700, IV, e 711). Salário da ativa não entra.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              {(['retire65', 'retire65Decimo'] as const).map(moneyInput)}
              <label className="block text-sm text-quantum-fgMuted">
                Meses do ano com direito (0 a 12)
                <input inputMode="numeric" className={input} value={months65} onChange={e => setMonths65(e.target.value)} />
              </label>
            </div>
          </fieldset>

          <fieldset className="mt-3 space-y-2">
            <legend className="text-sm font-medium text-quantum-fg">Instrução por pessoa (teto legal aplicado a cada uma)</legend>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {Array.from({ length: Math.min(depCount, 99) + 1 }, (_, i) => (
                <label key={i} className="block text-sm text-quantum-fgMuted">
                  {i === 0 ? 'Titular' : `Dependente ${i}`}
                  <input
                    inputMode="decimal" placeholder="0,00" className={`${input} text-right font-semibold tabular-nums`} value={education[i] ?? ''}
                    onChange={e => setEducation(list => { const next = [...list]; next[i] = e.target.value; return next; })}
                  />
                </label>
              ))}
            </div>
          </fieldset>
          </Step>

          {result?.best && result.complete && result.simplified && (
            <button type="button" onClick={() => document.getElementById(`${title}-saldo`)?.focus()} className="flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-quantum-accent px-4 text-sm font-semibold text-[var(--q-on-accent)] xl:hidden">
              <ChevronUp aria-hidden="true" size={18} /> Voltar ao resumo
            </button>
          )}

          {result && result.best && result.complete && result.simplified && (
            <Step id={`${title}-pendencias`} number={4} title="Detalhes do resultado" hint="Completa ou simplificada, pendências, memória de cálculo e guia" open={false}>
              <p className="text-sm text-quantum-fg">
                {partial ? 'Comparação provisória com os dados informados' : 'Modalidade mais vantajosa'}: <strong>{result.best.model === 'complete' ? 'completa' : 'simplificada'}</strong>
                {' '}(completa {formatBRL(totalTax(result.complete))} · simplificada {formatBRL(totalTax(result.simplified))}{minimum && ', com o imposto mínimo'}).
              </p>
              {result.retirement65Exempt.totalCents > 0 && (
                <p className="text-sm text-quantum-fg">
                  Parcela isenta de 65 anos: <strong>{formatBRL(result.retirement65Exempt.totalCents)}</strong>
                  {' '}(ajuste {formatBRL(result.retirement65Exempt.annualCents)} · 13º {formatBRL(result.retirement65Exempt.decimoCents)}).
                  Vai em rendimentos isentos da declaração.
                </p>
              )}
              {partial && <p className="text-sm">Confira as pendências antes de usar o planejamento e o guia de preenchimento.</p>}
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
                  <MemoryDownload result={result} pending={[
                    ...(prefill?.incompleteYear ? ['Ficha com meses faltantes.'] : []),
                    ...(prefillMissing ? [String(prefillMissing) + ' pendência(s) da ficha. Confira o passo 4 no aplicativo.'] : []),
                  ]} />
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
              {!partial && <>
                <TaxPlanningPanel input={parsed.input} />
                {!bank?.count ? <FilingGuidePanel input={parsed.input} result={result} payers={parsed.payers} /> :
                  <p className="text-xs text-quantum-fgMuted">Os pagamentos do extrato entram apenas na simulação. Use os comprovantes e informes para preencher a declaração.</p>}
              </>}
            </Step>
          )}
        </div>
      </div>
    </section>
  );
}

/** Ajuste mais o complemento do imposto mínimo, quando houver. */
const totalTax = (option: AnnualOption) => option.assessedTaxCents + (option.minimumTax?.additionalCents ?? 0);

function Step({ id, number, title, hint, open, children }: {
  id?: string; number: number; title: string; hint?: string; open: boolean; children: ReactNode;
}) {
  const Icon = [Wallet, Users, SlidersHorizontal, Files][number - 1] ?? Files;
  return (
    <details open={open} className="group/step min-w-0 rounded-2xl border border-quantum-border bg-quantum-card px-4 sm:px-5">
      <summary id={id} className="relative min-h-14 scroll-mt-24 cursor-pointer list-none py-3 pl-11 sm:py-4 pr-6 text-base font-semibold text-quantum-fg [&::-webkit-details-marker]:hidden">
        <span className="absolute left-0 top-3 grid sm:top-4 h-8 w-8 place-items-center rounded-xl bg-quantum-accentDim text-sm text-quantum-accent"><Icon size={18} aria-hidden="true" /><span className="sr-only">{number}.</span></span>{' '}
        {title}
        {hint && <span className="mt-0.5 block text-xs font-normal text-quantum-fgMuted sm:text-sm">{hint}</span>}
        <ChevronDown aria-hidden="true" className="absolute right-0 top-4 h-5 sm:top-5 w-5 text-quantum-fgMuted group-open/step:rotate-180" />
      </summary>
      <div className="space-y-3 border-t border-quantum-border pb-4 pt-3">{children}</div>
    </details>
  );
}

function Figure({ label, value, tone = 'neutral', main = false }: {
  label: string; value: string; tone?: 'good' | 'bad' | 'neutral'; main?: boolean;
}) {
  const color = tone === 'good' ? 'text-[#a2f2c4]' : tone === 'bad' ? 'text-[#ffcebc]' : 'text-white';
  return (
    <div className={main ? 'col-span-2 min-w-0 border-b border-white/20 pb-3' : 'min-w-0'}>
      <p className="text-xs text-[#d0e8dc]">{label}</p>
      <p className={`break-words font-semibold tabular-nums ${main ? 'text-3xl tracking-tight lg:text-4xl' : 'text-sm sm:text-lg'} ${color}`}>{value}</p>
    </div>
  );
}

function MemoryDownload({ result, pending, forecast }: {
  result: AnnualResult;
  pending: string[];
  forecast?: ForecastBasis;
}) {
  const download = () => {
    const content = annualMemory(result, pending, forecast);
    if (!content) return;
    const url = URL.createObjectURL(new Blob([content], { type: 'text/plain;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = 'irpf-' + result.calendarYear + (forecast ? '-cenario' : '-ajuste') + '.txt';
    try {
      link.click();
    } finally {
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  };
  return (
    <div className="my-2 text-sm">
      <button type="button" className="min-h-11 font-medium text-quantum-accent underline" onClick={download}>
        {forecast ? 'Baixar cenário confirmado (TXT)' : 'Baixar ajuste informado (TXT)'}
      </button>
      <p>O arquivo contém valores financeiros dos dois modelos, avisos e fontes. Guarde em local seguro.</p>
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

function PayrollScenario({ rows, current, inputClass }: {
  rows: NonNullable<PayrollTaxPrefill['forecastHistory']>;
  current: AnnualInput;
  inputClass: string;
}) {
  const last = rows[rows.length - 1]!;
  const [salary, setSalary] = useState(toField(last.regularCents));
  const [tax, setTax] = useState('');
  const [pension, setPension] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [extras, setExtras] = useState(false);
  const [incomeExtra, setIncomeExtra] = useState('');
  const [taxExtra, setTaxExtra] = useState('');
  const [pensionExtra, setPensionExtra] = useState('');
  const [saved, setSaved] = useState<ScenarioPoint[]>([]);
  const recurring = {
    taxableIncomeCents: parseBRLToCents(salary) ?? -1,
    withholdingCents: parseBRLToCents(tax) ?? -1,
    officialPensionCents: parseBRLToCents(pension) ?? -1,
  };
  const variable = extras ? {
    taxableIncomeCents: parseBRLToCents(incomeExtra) ?? -1,
    withholdingCents: parseBRLToCents(taxExtra) ?? -1,
    officialPensionCents: parseBRLToCents(pensionExtra) ?? -1,
  } : undefined;
  const projection = variable && variable.taxableIncomeCents <= 0
    ? null : projectPayroll(rows.length, rows, recurring, variable);
  const assumptions = { ...recurring, ...(variable ? { variable } : {}) };
  const matches = projection && projection.actual.taxableIncomeCents === current.taxableIncomeCents &&
    projection.actual.withholdingCents === current.withholdingCents &&
    projection.actual.officialPensionCents === current.officialPensionCents;
  const estimate = confirmed && projection && matches
    ? computeAnnualAdjustment({ ...current, ...projection.annual }) : null;
  const point = estimate?.status === 'complete' && estimate.best && projection ? {
    ...assumptions,
    balance: estimate.projectedTaxDueCents - estimate.projectedRefundCents,
  } : null;
  const difference = point && estimate?.complete && estimate.simplified
    ? Math.abs(totalTax(estimate.complete) - totalTax(estimate.simplified)) : 0;
  const duplicate = point && saved.some(item => item.taxableIncomeCents === point.taxableIncomeCents &&
    item.withholdingCents === point.withholdingCents && item.officialPensionCents === point.officialPensionCents &&
    item.variable?.taxableIncomeCents === point.variable?.taxableIncomeCents &&
    item.variable?.withholdingCents === point.variable?.withholdingCents &&
    item.variable?.officialPensionCents === point.variable?.officialPensionCents);
  const comparison = point && !duplicate ? [...saved, point] : saved;
  const balances = comparison.map(item => item.balance);
  const low = Math.min(...balances);
  const high = Math.max(...balances);
  const field = (label: string, value: string, update: (v: string) => void) => (
    <label className="block min-w-0">{label}
      <input className={inputClass} inputMode="decimal" value={value} onChange={e => {
        setConfirmed(false);
        update(e.target.value);
      }} />
    </label>
  );
  return (
    <details className="rounded-xl border border-quantum-border p-3 text-sm">
      <summary className="cursor-pointer font-medium">Simular até dezembro de {current.calendarYear}</summary>
      <p className="my-2">A ficha cobre {rows.length} de 12 meses. Simule apenas se os meses restantes ainda não tiverem sido pagos. Confira o salário regular do último mês e informe os descontos mensais previstos para os {12 - rows.length} meses restantes. Use 0 quando não houver desconto.</p>
      <p>Sem repetir extras ou 13º. As outras deduções e antecipações mantêm os valores da tela. Nada será gravado.</p>
      <div className="my-3 grid gap-3 sm:grid-cols-3">
        {field('Salário tributável fixo por mês', salary, setSalary)}
        {field('IR retido previsto por mês', tax, setTax)}
        {field('Previdência oficial prevista por mês', pension, setPension)}
      </div>
      <label className="flex min-h-11 items-center gap-2">
        <input type="checkbox" checked={extras} onChange={event => {
          setConfirmed(false);
          setExtras(event.target.checked);
        }} />
        Incluir extras tributáveis previstos até dezembro
      </label>
      {extras && <fieldset className="my-2 space-y-2">
        <legend className="font-medium">Total futuro, contado uma vez</legend>
        <p>Some só os extras ainda não recebidos desta fonte. Exclua o 13º e valores já incluídos no salário mensal. Informe 0 nos descontos se não houver.</p>
        <div className="grid gap-3 sm:grid-cols-3">
          {field('Total de extras tributáveis', incomeExtra, setIncomeExtra)}
          {field('IR retido sobre os extras', taxExtra, setTaxExtra)}
          {field('Previdência oficial sobre os extras', pensionExtra, setPensionExtra)}
        </div>
      </fieldset>}
      {!projection ? <p>Preencha os valores em reais, sem sinal negativo.{extras && ' O total de extras deve ser positivo.'}</p>
        : !matches ? <p>Os valores da tela divergem da ficha. Confira renda, retenção e previdência antes de projetar.</p>
        : <>
          <p>Renda tributável da ficha {formatBRL(projection.actual.taxableIncomeCents)} + previsão {formatBRL(projection.future.taxableIncomeCents)} = {formatBRL(projection.annual.taxableIncomeCents)}.</p>
          <label className="flex min-h-11 items-center gap-2">
            <input type="checkbox" checked={confirmed} onChange={e => setConfirmed(e.target.checked)} />
            Conferi a ficha e os valores previstos até dezembro
          </label>
          {estimate && <p role="status" className="font-medium">
            {estimate.status !== 'complete' || !estimate.best ? 'Há pendências na projeção. Confira os rendimentos antes de usar o saldo.'
              : estimate.projectedRefundCents ? <>Restituição no cenário de dezembro — {formatBRL(estimate.projectedRefundCents)}</>
              : estimate.projectedTaxDueCents ? <>Imposto a pagar no cenário de dezembro — {formatBRL(estimate.projectedTaxDueCents)}</>
              : 'Cenário de dezembro sem saldo a pagar ou restituir.'}
          </p>}
          {point && estimate?.best && difference > 0 && <p>
            Neste cenário, o modelo {estimate.best.model === 'complete' ? 'completo' : 'simplificado'} reduz o imposto
            em {formatBRL(difference)} em relação ao outro modelo. Confira os comprovantes antes de escolher.
          </p>}
          {point && point.balance > 0 && rows.length < 12 && <p className="rounded-lg border border-quantum-accent/40 p-3">
            <strong>Próximo passo do cenário confirmado.</strong>{' '}
            Para cobrir esse saldo, reserve {formatBRL(Math.ceil(point.balance / (12 - rows.length)))} por mês
            nos {12 - rows.length} meses projetados. Recalcule após cada pagamento. A reserva se baseia no cenário, com renda observada e hipóteses até dezembro.
          </p>}
          {estimate?.status === 'blocked' && <p>Revise o total anual de todas as fontes e as exclusões antes de planejar com esse cenário.</p>}
          {point && estimate && <MemoryDownload result={estimate} pending={[]} forecast={{ months: rows.length, ...assumptions }} />}
          {point && !duplicate && saved.length < 2 && <button type="button"
            className="min-h-11 font-medium text-quantum-accent underline" onClick={() => setSaved([...saved, point])}>
            Manter cenário para comparar
          </button>}
        </>}
      {saved.length > 0 && <section aria-label="Comparação de cenários" className="mt-2 space-y-2 border-t border-quantum-border pt-3">
        <p>Altere os valores mensais acima e confirme para comparar. Os cenários ficam só nesta tela e são descartados ao alterar os dados do ajuste.</p>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {comparison.map((item, i) => (
            <div key={i} className="min-w-0 rounded-lg border border-quantum-border p-3 [overflow-wrap:anywhere]">
              <strong>{i === saved.length ? 'Atual' : `Cenário ${i + 1}`}</strong>
              <p>Valores mensais previstos</p>
              <p>Salário {formatBRL(item.taxableIncomeCents)}</p>
              <p>IR retido {formatBRL(item.withholdingCents)}</p>
              <p>Previdência {formatBRL(item.officialPensionCents)}</p>
              {item.variable && <p>Extras no período {formatBRL(item.variable.taxableIncomeCents)} · IR {formatBRL(item.variable.withholdingCents)} · previdência {formatBRL(item.variable.officialPensionCents)}</p>}
              <p className="mt-1 font-medium">{scenarioBalance(item.balance)}</p>
              {i < saved.length && <button type="button" className="min-h-11 underline"
                onClick={() => setSaved(saved.filter((_, index) => index !== i))}>Remover cenário {i + 1}</button>}
            </div>
          ))}
        </div>
        <div aria-live="polite" aria-atomic="true">
          {comparison.length > 1 && <>
            <p>Saldos simulados entre {scenarioBalance(low)} e {scenarioBalance(high)}.</p>
            {low < 0 && high > 0 && (
              <p className="mt-2 font-medium text-[var(--q-badge-warning-fg)]">
                Um cenário indica restituição e outro, imposto a pagar. Antes de contar com a restituição,
                confira o salário, os extras, a previdência e o IR retido no próximo contracheque.
              </p>
            )}
          </>}
        </div>
      </section>}
    </details>
  );
}

type ScenarioPoint = {
  variable?: ForecastBasis['variable'];
  taxableIncomeCents: number;
  withholdingCents: number;
  officialPensionCents: number;
  balance: number;
};

function scenarioBalance(cents: number) {
  if (!cents) return 'saldo zero';
  return formatBRL(Math.abs(cents)) + (cents > 0 ? ' a pagar' : ' a restituir');
}
