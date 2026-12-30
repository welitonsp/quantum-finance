import type { DocumentReview } from './tax/reconcileIncome';
import SourceReadings from './SourceReadings';
import HousingLoanReview from './HousingLoanReview';
import IncomeReview from './IncomeReview';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAllTransactions } from '../../hooks/useAllTransactions';
import TransactionReport from './TransactionReport';
import { useAnnualSheet } from './useAnnualSheet';
import { AnnualForm } from './AnnualAdjustmentPanel';
import PayrollOrigin from './PayrollOrigin';
import { useSavedPayrollIR } from './useSavedPayrollIR';
import { DEFAULT_IR_CALENDAR_YEAR } from './tax/rules2026';
import { clearPayrollPrefill, peekPayrollPrefill } from './tax/payrollHandoff';

const PayrollReview = lazy(() => import('./PayrollReview'));

interface Props {
  uid: string;
}

export default function IRPage({ uid }: Props) {
  return <IRSession key={uid} uid={uid} />;
}

function IRSession({ uid }: Props) {
  // Histórico inteiro: o preço médio depende de compras de anos anteriores.
  const history = useAllTransactions(uid);
  // Adia o informe até a primeira consulta e conserva os filtros ao voltar.
  const [report, setReport] = useState<'unopened' | 'open' | 'hidden'>('unopened');
  const { sheet, importSheet, clear } = useAnnualSheet();
  const [review, setReview] = useState<DocumentReview | null>(null);
  const [revision, setRevision] = useState(0);
  const top = useRef<HTMLDivElement>(null);

  function returnToForm() {
    clear();
    setReport(current => current === 'open' ? 'hidden' : current);
    top.current?.focus();
    top.current?.scrollIntoView?.({ block: 'start' });
  }

  // Valores vindos da ficha anual da Remuneração (uso único, só em memória).
  const [payrollPrefill, setPayrollPrefill] = useState(() => peekPayrollPrefill(uid));
  useEffect(() => clearPayrollPrefill(), []);
  const sheetYear = payrollPrefill?.input.calendarYear;
  const [year, setYear] = useState(sheetYear ?? DEFAULT_IR_CALENDAR_YEAR);
  const explicit = sheetYear === year ? payrollPrefill : undefined;
  const { result, select, noRecords } = useSavedPayrollIR(uid, year, revision, Boolean(explicit));
  const saved = result.kind === 'ready' ? result : undefined;
  const prefill = explicit ?? saved?.prefill;

  function startYear(next: number) {
    setReview(null);
    setYear(next);
    setRevision(n => n + 1);
  }

  return (
    <div ref={top} tabIndex={-1} className="w-full min-w-0 scroll-mt-24">
      <h1 className="sr-only">Imposto de Renda</h1>
      {sheet && (
        <section aria-label="Importação da ficha anual" className="min-w-0 space-y-3 text-quantum-fg">
          <button type="button" onClick={returnToForm} className="flex min-h-11 items-center gap-2 text-sm font-semibold text-quantum-accent">
            <ArrowLeft size={18} aria-hidden="true" /> Cancelar importação
          </button>
          {sheet.type === 'loading' && <p role="status">Lendo o PDF neste aparelho…</p>}
          {sheet.type === 'error' && <p role="alert">{sheet.message}</p>}
          {sheet.type === 'review' && (
            <Suspense fallback={<p role="status">Preparando a conferência…</p>}>
              <PayrollReview payroll={sheet.payroll} onApply={next => {
                setPayrollPrefill(next);
                startYear(next.input.calendarYear);
                returnToForm();
              }} />
            </Suspense>
          )}
        </section>
      )}
      <div id="ir-planning" className="space-y-4" hidden={report === 'open' || !!sheet}>
        {result.kind === 'empty' || result.kind === 'ready' ? (
          <AnnualForm key={revision} review={review} calendarYear={year} sheetYear={sheetYear} onYearChange={startYear}
            syncDependents history={history} uid={uid} noSavedPayroll={noRecords}
            onReport={() => setReport('open')} onImport={importSheet}
            origin={saved && <PayrollOrigin data={saved} />}
            {...(prefill ? { prefill } : {})} />
        ) : (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border border-quantum-border bg-quantum-card p-4 text-sm">
            {result.kind === 'loading' && <p role="status" aria-busy="true">Conferindo contracheques de {year}…</p>}
            {result.kind === 'error' && <>
              <p role="alert">Não foi possível conferir os contracheques de {year}.</p>
              <button type="button" className="min-h-11 font-semibold text-quantum-accent" onClick={() => select()}>Tentar novamente</button>
            </>}
            {result.kind === 'choose' && <>
              <p className="w-full">Escolha a fonte principal de {year}. Inclua as demais em “Adicionar outra fonte pagadora”.</p>
              {[...result.sources].map(([id, label]) => (
                <button key={id} type="button" className="min-h-11 break-words font-semibold text-quantum-accent"
                  onClick={() => select(id)}>{label}</button>
              ))}
            </>}
            <button type="button" className="min-h-11 text-quantum-accent underline" onClick={() => select(null)}>Preencher manualmente</button>
          </div>
        )}
        <section aria-label="Conferências complementares" className="space-y-2 pt-2">
          <h2 className="text-base font-semibold text-quantum-fg">Conferências complementares</h2>
          <IncomeReview payroll={prefill} revision={revision} onReview={setReview} />
          <HousingLoanReview />
          <SourceReadings />
        </section>
      </div>

      {report !== 'unopened' && <TransactionReport hidden={report === 'hidden'} history={history} returnToForm={returnToForm} />}
    </div>
  );
}
