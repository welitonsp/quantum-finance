import { useId, useRef, useState, type ChangeEvent } from 'react';
import { ChartColumn, FileText, Upload } from 'lucide-react';
import { formatPayrollMoney as format } from './payrollDisplay';
import { useRhnetReader } from './useRhnetReader';
import { PayslipComparison, AnnualSourceReview } from './PayrollComparisons';
import AnnualPayrollPanel from './AnnualPayrollPanel';
import AnnualPayrollReportPanel from './AnnualPayrollReportPanel';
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
import { useAnnualReview } from './useAnnualReview';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import PayrollLoansSync from './PayrollLoansSync';
import type { AnnualTaxSummary } from './annualTaxSummary';

// As classificações de proventos e descontos são compartilhadas entre os painéis e somem ao trocar de PDF.
function AnnualDocument({ uid, payroll, onOpenInIR, onSaved }: {
  uid: string; payroll: AnnualPayroll; onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined; onSaved: () => void;
}) {
  const { composition, summary } = useAnnualReview();
  return <>
    {PAYROLL_SAVE_ENABLED && <AnnualPayrollSavePanel key={payroll.year} uid={uid} payroll={payroll} onSaved={onSaved} />}
    <AnnualPayrollPanel payroll={payroll} format={format} {...composition} />
    <AnnualSourceReview annual={payroll} />
    <AnnualPayrollReportPanel payroll={payroll} choices={summary.earnings} />
    <AnnualTaxSummaryPanel payroll={payroll} {...summary} {...(onOpenInIR ? { onOpenInIR } : {})} />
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
  const [toolbar, setToolbar] = useState<HTMLDivElement | null>(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const { state, read, clear } = useRhnetReader();
  // Vários contracheques de uma vez: cada PDF tem a própria prévia e confirmação.
  const [batch, setBatch] = useState<{ id: number; files: File[] } | null>(null);
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files ?? []);
    if (!files.length) return;
    if (files.length === 1) { setBatch(null); read(event); return; }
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
      <div className="flex flex-wrap items-center justify-between gap-3">
        {browsing ? <div className="min-w-0 flex-1 basis-36 space-y-1">
          <h3 className="text-xl font-semibold tracking-tight sm:text-2xl">{mode === 'annual' ? 'Ficha anual' : 'Contracheque'}</h3>
          <p className="sr-only">Folhas salvas · {mode === 'annual'
            ? 'Veja o ano por fonte pagadora.'
            : 'Cada mês salvo atualiza sua ficha anual.'}</p>
        </div> : <div className="space-y-1">
          <h3 className="text-sm font-semibold">{copy.title}</h3>
          <p className="text-sm text-quantum-fgMuted">{copy.hint}</p>
          {PAYROLL_SAVE_ENABLED && <p className="text-xs text-quantum-fgMuted">A prévia do PDF é local. Salvar ou lançar valores exige sua confirmação.</p>}
        </div>}
        {browsing && <div ref={setToolbar} className="order-last min-w-0 basis-full empty:hidden lg:order-none lg:basis-auto lg:max-w-[65%]" />}
        <button ref={importButton} type="button" onClick={() => input.current?.click()}
          aria-busy={state.type === 'loading'} disabled={state.type === 'loading'}
          className={`${modulePrimaryButton} min-h-11 ${browsing ? 'shrink-0' : 'w-full sm:w-auto'}`}>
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
    {browsing && <SavedPayrollView toolbar={toolbar} uid={uid} mode={mode} onOpenInIR={onOpenInIR} />}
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
          <PayslipComparison primary={preview} />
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
  const heading = useId();
  return <section aria-labelledby={heading} className="space-y-4 text-quantum-fg">
    <h2 id={heading} className={PAYROLL_SAVE_ENABLED ? 'sr-only' : 'text-base font-semibold'}>{mode === 'annual' ? 'Ficha financeira anual' : 'Contracheque mensal'}</h2>
    {!PAYROLL_SAVE_ENABLED && <p className="text-sm text-quantum-fgMuted">{mode === 'annual' ? 'Confira a ficha financeira anual do RHNet neste dispositivo.' : 'Confira o contracheque mensal do RHNet neste dispositivo.'} Nada é salvo ou lançado em Movimentações nesta etapa.</p>}
    <Reader key={`${uid}:${mode}`} uid={uid} mode={mode} onOpenInIR={onOpenInIR} onSwitchMode={onSwitchMode} />
  </section>;
}
