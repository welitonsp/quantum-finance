import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ChartColumn, FileText, Upload } from 'lucide-react';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { fromCentavos, type Centavos } from '../../shared/types/money';
import AnnualPayrollPanel from './AnnualPayrollPanel';
import AnnualPayrollReportPanel from './AnnualPayrollReportPanel';
import type { RhnetDocument, RhnetPreview } from './readRhnetPayslip';
import PayrollDeductionsReview from './PayrollDeductionsReview';
import PayslipOverview from './PayslipOverview';
import PayrollSavePanel from './PayrollSavePanel';
import AnnualPayrollSavePanel from './AnnualPayrollSavePanel';
import PayrollExample from './PayrollExample';
import SavedPayrollView from './SavedPayrollView';
import PayrollHistoryPanel from './PayrollHistoryPanel';
import PayrollBatchImport from './PayrollBatchImport';
import { PAYROLL_SAVE_ENABLED } from './payrollSaveEnabled';
import { ModuleEmpty, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { compareAnnualToPayslip } from './compareAnnualToPayslip';
import { compareRhnetPayslips } from './compareRhnetPayslips';
import { emptyEarningClassification, type EarningClassification } from './annualEarningsComposition';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import PayrollLoansSync from './PayrollLoansSync';
import {
  emptyIncomeTaxClassification, emptyTaxClassification, type AnnualTaxSummary, type IncomeTaxClassification, type TaxClassification,
} from './annualTaxSummary';

const brl = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const format = (value: Centavos) => brl.format(fromCentavos(value));

function useLocalPayslip() {
  const request = useRef(0);
  const [state, setState] = useState<
    { type: 'idle' | 'loading' } | { type: 'error'; message: string } | { type: 'ready'; document: RhnetDocument }
  >({ type: 'idle' });

  async function read(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Não manter o objeto File no input após a seleção.
    event.target.value = '';
    if (!file) return;
    const current = ++request.current;
    setState({ type: 'loading' });
    try {
      const { readRhnetDocument, RhnetReadError } = await import('./readRhnetPayslip');
      try {
        const document = await readRhnetDocument(file);
        if (request.current === current) setState({ type: 'ready', document });
      } catch (error) {
        if (request.current === current) {
          setState({ type: 'error', message: error instanceof RhnetReadError ? error.message : 'Não foi possível ler o PDF.' });
        }
      }
    } catch {
      if (request.current === current) setState({ type: 'error', message: 'Não foi possível abrir o leitor. Tente novamente.' });
    }
  }

  function clear() {
    request.current++;
    setState({ type: 'idle' });
  }

  return { state, read, clear };
}

const monthLabel = (value: string) => value.split('-').reverse().join('/');
const signed = (value: Centavos) => value > 0 ? `+${format(value)}` : format(value);

function Comparison({ primary }: { primary: RhnetPreview }) {
  const inputId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const { state, read, clear } = useLocalPayslip();
  const monthly = state.type === 'ready' && state.document.kind === 'monthly' ? state.document.preview : null;
  const result = monthly ? compareRhnetPayslips(primary, monthly, confirmed) : null;
  return <fieldset className={`min-w-0 space-y-2 ${moduleCard} p-4`}>
    <legend className="px-1 text-sm font-semibold">Por que o líquido mudou?</legend>
    <label htmlFor={inputId} className="block text-sm">Selecionar outro mês em PDF</label>
    <input id={inputId} type="file" accept="application/pdf,.pdf" className="block max-w-full text-sm"
      onChange={event => { if (event.currentTarget.files?.length) setConfirmed(false); void read(event); }} />
    {state.type === 'loading' && <p role="status">Conferindo o segundo PDF…</p>}
    {state.type === 'error' && <p role="alert" className="text-sm">{state.message}</p>}
    {state.type !== 'idle' && <button type="button" onClick={() => { clear(); setConfirmed(false); }} className={moduleSecondaryButton}>Limpar comparação</button>}
    {result?.status === 'same-month' && <p role="alert" className="text-sm">Os dois PDFs têm a mesma competência. Escolha outro mês.</p>}
    {state.type === 'ready' && state.document.kind === 'annual' && <p role="alert">Use um contracheque mensal para comparar. A ficha anual pode ser aberta no campo principal.</p>}
    {monthly && result?.status !== 'same-month' && <label className="flex items-start gap-2 text-sm">
      <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.currentTarget.checked)} />
      <span>Confirmo que os dois PDFs são da mesma fonte pagadora e de folhas mensais, sem 13º ou folha complementar.</span>
    </label>}
    {result?.status === 'inconsistent' && <p role="alert" className="text-sm">A soma das rubricas não explica o líquido. Não foi possível comparar.</p>}
    {result?.status === 'ready' && <div className="space-y-2 text-sm">
      <p role="status" className="font-medium">
        {monthLabel(result.older)} → {monthLabel(result.newer)}: {result.delta === 0 ? 'líquido sem alteração' : `variação de ${signed(result.delta)} no líquido`}.
      </p>
      {result.impacts.length ? <ul aria-label="Impacto das rubricas no líquido" className="divide-y divide-quantum-fgMuted/20">
        {result.impacts.map(item => <li key={`${item.nature}:${item.code}`} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{item.description} ({item.nature.toLowerCase()})</span><span className="tabular-nums">{signed(item.impact)}</span>
        </li>)}
      </ul> : <p>Nenhuma rubrica mudou de valor.</p>}
    </div>}
  </fieldset>;
}

function AnnualSourceReview({ annual }: { annual: AnnualPayroll }) {
  const inputId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const { state, read, clear } = useLocalPayslip();
  const monthly = state.type === 'ready' && state.document.kind === 'monthly' ? state.document.preview : null;
  const check = monthly ? compareAnnualToPayslip(annual, monthly, confirmed) : null;
  return <fieldset className={`min-w-0 space-y-2 ${moduleCard} p-4 text-sm`}>
    <legend className="px-1 font-semibold">Conferir ficha com contracheque</legend>
    <p className="text-quantum-fgMuted">Compare os valores da mesma folha. Esta conferência não junta os documentos, não confirma depósito nem faz lançamentos.</p>
    <label htmlFor={inputId} className="block">Selecionar contracheque mensal para conferência</label>
    <input id={inputId} type="file" accept="application/pdf,.pdf" className="block max-w-full"
      onChange={event => { if (event.currentTarget.files?.length) setConfirmed(false); void read(event); }} />
    {state.type === 'loading' && <p role="status">Lendo o contracheque…</p>}
    {state.type === 'error' && <p role="alert">{state.message}</p>}
    {state.type === 'ready' && state.document.kind === 'annual' && <p role="alert">Selecione um contracheque mensal, não outra ficha anual.</p>}
    {state.type !== 'idle' && <button type="button" className={moduleSecondaryButton}
      onClick={() => { clear(); setConfirmed(false); }}>Limpar conferência entre documentos</button>}
    {check?.status === 'outside-year' && <p role="alert">O contracheque não pertence ao ano da ficha.</p>}
    {monthly && check?.status !== 'outside-year' && <label className="flex items-start gap-2">
      <input type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.currentTarget.checked)} />
      <span>Confirmo que é o mesmo titular, a mesma fonte pagadora e a mesma folha mensal de {monthLabel(monthly.reference)}, sem 13º ou folha complementar.</span>
    </label>}
    {check?.status === 'unavailable' && <p role="alert">Não há rubricas suficientes nessa competência para conferir as duas fontes.</p>}
    {check?.status === 'match' && <p role="status" className="font-medium">
      Totais e rubricas coincidem em {monthLabel(check.reference)}. Líquido nos documentos: {format(check.totals.net)}.
    </p>}
    {check?.status === 'different' && <div className="space-y-2">
      <p role="alert">Os documentos divergem em {monthLabel(check.reference)}. Eles não foram combinados.</p>
      <p>{check.totalsMatch ? 'Os totais coincidem, mas há diferença nas rubricas.' : 'Há diferença em bruto, descontos ou líquido.'}</p>
      {check.differences.length > 0 && <ul aria-label="Rubricas divergentes" className="list-inside list-disc">
        {check.differences.map(row => <li key={`${row.nature}:${row.code}`}>{row.code} · {row.nature}</li>)}
      </ul>}
    </div>}
  </fieldset>;
}

// As classificações de proventos e descontos são compartilhadas entre os painéis e somem ao trocar de PDF.
function AnnualDocument({ uid, payroll, onOpenInIR, onSaved }: {
  uid: string; payroll: AnnualPayroll; onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined; onSaved: () => void;
}) {
  const [classification, setClassification] = useState<EarningClassification>(emptyEarningClassification);
  const [taxClassification, setTaxClassification] = useState<TaxClassification>(emptyTaxClassification);
  const [incomeTaxClassification, setIncomeTaxClassification] = useState<IncomeTaxClassification>(emptyIncomeTaxClassification);
  return <>
    {PAYROLL_SAVE_ENABLED && <AnnualPayrollSavePanel key={payroll.year} uid={uid} payroll={payroll} onSaved={onSaved} />}
    <AnnualPayrollPanel payroll={payroll} format={format} classification={classification} onClassificationChange={setClassification} />
    <AnnualSourceReview annual={payroll} />
    <AnnualPayrollReportPanel payroll={payroll} choices={classification.choices} />
    <AnnualTaxSummaryPanel payroll={payroll} earnings={classification.choices}
      classification={taxClassification} onClassificationChange={setTaxClassification}
      income={incomeTaxClassification} onIncomeChange={setIncomeTaxClassification} {...(onOpenInIR ? { onOpenInIR } : {})} />
  </>;
}

export type RemuneracaoMode = 'monthly' | 'annual';

const MODE_COPY: Record<RemuneracaoMode, { title: string; hint: string; inputLabel: string; idle: string }> = {
  monthly: {
    title: 'Importe o contracheque do mês',
    hint: 'Contracheque mensal do RHNet em PDF, até 2 MB. Você pode escolher vários meses de uma vez.',
    inputLabel: 'Selecionar contracheque mensal em PDF',
    idle: 'Confira o líquido, revise os descontos e compare com outro mês para ver o que mudou.',
  },
  annual: {
    title: 'Importe a ficha financeira anual',
    hint: 'Ficha financeira anual do RHNet em PDF, até 2 MB.',
    inputLabel: 'Selecionar ficha financeira anual em PDF',
    idle: 'Acompanhe o ano mês a mês, separe extras e 13º, salve os meses no histórico e leve os totais ao Imposto de Renda.',
  },
};

function Reader({ uid, mode, onOpenInIR, onSwitchMode }: {
  uid: string; mode: RemuneracaoMode;
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
  onSwitchMode?: ((mode: RemuneracaoMode) => void) | undefined;
}) {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const importButton = useRef<HTMLButtonElement>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const { state, read, clear } = useLocalPayslip();
  // Vários contracheques de uma vez: cada PDF tem a própria prévia e confirmação.
  const [batch, setBatch] = useState<{ id: number; files: File[] } | null>(null);
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    if (files.length === 1) { setBatch(null); void read(event); return; }
    event.target.value = '';
    clear();
    setBatch(previous => ({ id: (previous?.id ?? 0) + 1, files }));
  }
  function goBack() {
    clear();
    setBatch(null);
    requestAnimationFrame(() => importButton.current?.focus());
  }
  const loaded = state.type === 'ready' ? state.document : null;
  // Cada aba abre só o seu tipo de documento; o outro tipo recebe um atalho para a aba certa.
  const mismatch = loaded && (loaded.kind === 'annual') !== (mode === 'annual');
  const document = mismatch ? null : loaded;
  const preview = document?.kind === 'monthly' ? document.preview : null;
  const copy = MODE_COPY[mode];
  const idle = state.type === 'idle' && !batch;
  const browsing = PAYROLL_SAVE_ENABLED && idle;
  return <>
    <div className={browsing ? '' : `space-y-3 ${moduleCard} p-4 sm:p-5`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        {browsing ? <p className="self-center text-sm text-quantum-fgMuted">Folhas salvas · {mode === 'annual' ? 'Os contracheques salvos formam a ficha por ano e fonte. Use o PDF anual para conferir ou preencher meses ausentes.' : 'Salve o contracheque para atualizar a ficha anual e preparar o IR.'}</p> : <div className="space-y-1">
          <h3 className="text-sm font-semibold">{copy.title}</h3>
          <p className="text-sm text-quantum-fgMuted">{copy.hint}</p>
          {PAYROLL_SAVE_ENABLED && <p className="text-xs text-quantum-fgMuted">A prévia do PDF é local. Salvar ou lançar valores exige sua confirmação.</p>}
        </div>}
        <button ref={importButton} type="button" onClick={() => input.current?.click()}
          aria-busy={state.type === 'loading'} disabled={state.type === 'loading'}
          className={`${modulePrimaryButton} min-h-11 w-full sm:w-auto`}>
          <Upload aria-hidden="true" className="h-4 w-4" />
          {state.type === 'loading' ? 'Lendo PDF…' : state.type === 'ready' ? 'Importar outro PDF' : 'Importar PDF'}
        </button>
      </div>
      <label htmlFor={inputId} className="sr-only">{copy.inputLabel}</label>
      <input ref={input} id={inputId} type="file" accept="application/pdf,.pdf" multiple={mode === 'monthly'} onChange={choose} hidden />
      {!browsing && idle && <p className="text-xs text-quantum-fgMuted">A prévia abre aqui, sem enviar o PDF e sem criar lançamentos.</p>}
      {mismatch && <div role="alert" className="space-y-2 rounded-lg border border-quantum-border p-3 text-sm">
        <p>{mode === 'monthly'
          ? 'Este PDF é uma ficha financeira anual. Ela é conferida na aba Ficha anual.'
          : 'Este PDF é um contracheque mensal. Ele é conferido na aba Contracheque.'}</p>
        {onSwitchMode && <button type="button" onClick={() => onSwitchMode(mode === 'monthly' ? 'annual' : 'monthly')}
          className={`${modulePrimaryButton} min-h-11`}>
          {mode === 'monthly' ? 'Ir para Ficha anual' : 'Ir para Contracheque'}
        </button>}
      </div>}
      {state.type === 'loading' && <p role="status" className="text-sm">Arquivo selecionado. Conferindo as páginas do PDF…</p>}
      {state.type === 'error' && <p role="alert" className="rounded-lg border border-quantum-border p-2 text-sm text-quantum-fg">{state.message}</p>}
      {!idle && <button type="button" onClick={goBack}
        className={moduleSecondaryButton}>
        {PAYROLL_SAVE_ENABLED ? 'Voltar às folhas salvas' : 'Limpar conferência'}
      </button>}
    </div>
    {browsing && <SavedPayrollView uid={uid} mode={mode} onOpenInIR={onOpenInIR} />}
    {batch && <PayrollBatchImport key={batch.id} uid={uid} files={batch.files} format={format} canSave={PAYROLL_SAVE_ENABLED}
      onSaved={() => setHistoryVersion(v => v + 1)} onOpenInIR={onOpenInIR} />}
    {!browsing && idle && <article className={moduleCard}>
      <ModuleEmpty icon={mode === 'monthly' ? FileText : ChartColumn} message={copy.idle} />
      <div className="px-4 pb-6"><PayrollExample mode={mode} /></div>
    </article>}
    {document?.kind === 'annual' && <AnnualDocument uid={uid} payroll={document.preview} onOpenInIR={onOpenInIR} onSaved={() => setHistoryVersion(v => v + 1)} />}
    {preview && <div className="mt-4 space-y-4">
      <PayslipOverview preview={preview} format={format} />
      <div className="grid gap-4 lg:grid-cols-2 [&>*]:min-w-0">
        <PayrollDeductionsReview preview={preview} format={format} />
        <div className="space-y-4">
          {PAYROLL_SAVE_ENABLED && <PayrollSavePanel onOpenInIR={onOpenInIR} uid={uid} preview={preview} onSaved={() => setHistoryVersion(v => v + 1)} />}
          {PAYROLL_SAVE_ENABLED && <PayrollLoansSync uid={uid} preview={preview} format={format} />}
          <Comparison primary={preview} />
        </div>
      </div>
    </div>}
    {PAYROLL_SAVE_ENABLED && mode === 'monthly' && <details className="space-y-2">
      <summary className="cursor-pointer py-3 text-sm font-semibold">Histórico e lançamentos em Movimentações</summary>
      <PayrollHistoryPanel key={historyVersion} uid={uid} version={historyVersion} format={format} />
    </details>}
  </>;
}

export default function RemuneracaoPanel({ uid, mode = 'monthly', onOpenInIR, onSwitchMode }: {
  uid: string; mode?: RemuneracaoMode;
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
  onSwitchMode?: ((mode: RemuneracaoMode) => void) | undefined;
}) {
  const { isPrivacyMode } = usePrivacy();
  const heading = useId();
  return <section aria-labelledby={heading} className="space-y-4 text-quantum-fg">
    <h2 id={heading} className={PAYROLL_SAVE_ENABLED ? 'sr-only' : 'text-base font-semibold'}>{mode === 'annual' ? 'Ficha financeira anual' : 'Contracheque mensal'}</h2>
    {!PAYROLL_SAVE_ENABLED && <p className="text-sm text-quantum-fgMuted">{mode === 'annual' ? 'Confira a ficha financeira anual do RHNet neste dispositivo.' : 'Confira o contracheque mensal do RHNet neste dispositivo.'} Nada é salvo ou lançado em Movimentações nesta etapa.</p>}
    {isPrivacyMode ? <p className="text-sm">A conferência fica oculta no modo privacidade.</p> : <Reader key={`${uid}:${mode}`} uid={uid} mode={mode} onOpenInIR={onOpenInIR} onSwitchMode={onSwitchMode} />}
  </section>;
}
