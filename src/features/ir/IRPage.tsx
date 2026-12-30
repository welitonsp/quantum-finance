import type { DocumentReview } from './tax/reconcileIncome';
import SourceReadings from './SourceReadings';
import HousingLoanReview from './HousingLoanReview';
import IncomeReview from './IncomeReview';
import { lazy, Suspense, useEffect, useRef, useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import { useAllTransactions } from '../../hooks/useAllTransactions';
import TransactionReport from './TransactionReport';
import { useAnnualSheet } from './useAnnualSheet';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';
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
                setReview(null);
                setPayrollPrefill(next);
                setRevision(n => n + 1);
                returnToForm();
              }} />
            </Suspense>
          )}
        </section>
      )}
      <div id="ir-planning" className="space-y-4" hidden={report === 'open' || !!sheet}>
        <AnnualAdjustmentPanel key={revision} review={review}
          syncDependents history={history} uid={uid}
          onReport={() => setReport('open')} onImport={importSheet}
          {...(payrollPrefill ? { prefill: payrollPrefill } : {})} />
        <section aria-label="Conferências complementares" className="space-y-2 pt-2">
          <h2 className="text-base font-semibold text-quantum-fg">Conferências complementares</h2>
          <IncomeReview payroll={payrollPrefill ?? undefined} revision={revision} onReview={setReview} />
          <HousingLoanReview />
          <SourceReadings />
        </section>
      </div>

      {report !== 'unopened' && <TransactionReport hidden={report === 'hidden'} history={history} returnToForm={returnToForm} />}
    </div>
  );
}
