import { HistoryInsights } from './PayTools';
import type { RhnetPreview } from './readRhnetPayslip';
import { monthLabel } from './payrollDisplay';
import PayrollExample from './PayrollExample';
import { useEffect, useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { AnnualOverview } from './AnnualPayrollPanel';
import PayslipOverview from './PayslipOverview';
import { loadMonthIndex, loadSavedMonths, savedYear, type SavedMonth } from './savedPayroll';

import AnnualEarningsCompositionPanel from './AnnualEarningsCompositionPanel';
import AnnualPayrollReportPanel from './AnnualPayrollReportPanel';
import SavedPayrollChange from './SavedPayrollChange';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import { useAnnualReview } from './useAnnualReview';
import type { AnnualTaxSummary } from './annualTaxSummary';

type Props = {
  uid: string;
  mode: 'annual' | 'monthly';
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
};

// O componente pai é remontado pela chave das folhas. As escolhas não
// acompanham outra fonte, competência ou sessão. A classificação dos proventos
// vale para o relatório e para o IR: a pessoa classifica uma vez só.
function SavedYearReview({ data, sources, open }: {
  data: ReturnType<typeof savedYear>; sources: number; open?: ((summary: AnnualTaxSummary) => void) | undefined;
}) {
  const { composition, summary: taxProps } = useAnnualReview();
  const [report, setReport] = useState(false);
  const { payroll, present } = data;
  return <div className="space-y-3">
    <AnnualEarningsCompositionPanel payroll={payroll} present={present} {...composition} />
    <button type="button" aria-expanded={report} className="min-h-11 rounded-xl bg-quantum-accentDim px-4 text-sm font-semibold text-quantum-accent" onClick={() => setReport(value => !value)}>
      {report ? 'Ocultar relatório de rubricas' : 'Consultar e baixar rubricas'} · {payroll.year}
    </button>
    {report && <AnnualPayrollReportPanel payroll={payroll} choices={taxProps.earnings} present={present} />}
    {open && <details className="space-y-3">
      <summary className="cursor-pointer py-3 font-semibold text-quantum-accent">
        Preparar Imposto de Renda · {payroll.year}
      </summary>
      <p className="text-sm">Confira os tipos de provento em Composição dos proventos, a tributação e os descontos antes de simular.
        {' '}A consulta considera apenas a fonte selecionada e os {present.size} meses salvos.
        {sources > 1 && ' Há outras fontes neste ano. Elas não foram somadas.'}</p>
      <AnnualTaxSummaryPanel payroll={payroll} {...taxProps}
        onOpenInIR={summary => open({ ...summary, savedCoverage: { months: present.size, sources } })} />
    </details>}
  </div>;
}

type Request<T> = { status: 'loading' | 'error' } | { status: 'ready'; value: T };

function useRequest<T>(load: (signal: AbortSignal) => Promise<T>) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<Request<T>>({ status: 'loading' });
  // A chave do componente muda ao trocar de usuário ou de registros.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    void load(signal).then(value => {
      if (!signal.aborted) setResult({ status: 'ready', value });
    }, () => {
      if (!signal.aborted) setResult({ status: 'error' });
    });
    return () => controller.abort();
  }, [attempt]);
  function retry() {
    setResult({ status: 'loading' });
    setAttempt(v => v + 1);
  }
  return { result, retry };
}

function Pending({ status, retry }: { status: 'loading' | 'error'; retry: () => void }) {
  return status === 'loading' ? <p role="status" className="text-sm">Consultando folhas salvas…</p>
    : <div role="alert" className="space-y-2 text-sm">
      <p>Não foi possível conferir as folhas salvas. Seus registros estão preservados.</p>
      <button type="button" className="min-h-11 rounded-lg border border-quantum-border px-3" onClick={retry}>Tentar de novo</button>
    </div>;
}

function SavedInsights({ uid, current, prior }: { uid: string; current: RhnetPreview; prior: SavedMonth[] }) {
  const { result, retry } = useRequest(signal => prior.length ? loadSavedMonths(uid, prior, signal) : Promise.resolve([]));
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  return <HistoryInsights current={current} prior={result.value} />;
}

function SavedDetails({ uid, records, mode, sources, previous, prior = [], onOpenInIR }: Props & { prior?: SavedMonth[]; records: SavedMonth[]; sources: number; previous?: SavedMonth | undefined }) {
  const { result, retry } = useRequest(async signal => {
    const sheets = await loadSavedMonths(uid, records, signal);
    return mode === 'annual' ? savedYear(sheets) : sheets[0]!;
  });
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  const data = result.value;
  return 'payroll' in data
    ? <>
      <section className="rounded-2xl border border-quantum-border bg-quantum-card p-4">
      <p className="text-sm">
        {data.present.size} de 12 competências salvas em {data.payroll.year} · {records[0]?.label}.
        {data.present.size < 12 && ' Meses sem folha: ' + ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez']
          .filter((_, i) => !data.present.has(i)).join(', ') + '.'}
      </p>
      <div aria-hidden="true" className="mt-3 grid grid-cols-6 gap-2 text-center text-xs sm:grid-cols-12">
        {['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'].map((name, i) =>
          <div key={name} className={data.present.has(i) ? 'font-semibold text-quantum-accent' : 'text-quantum-fgMuted'}>
            <span className={'mb-1 block h-2 rounded-full ' + (data.present.has(i) ? 'bg-quantum-accent' : 'border border-dashed border-quantum-fgMuted')} />
            {name}
          </div>)}
      </div>
      </section>
      <AnnualOverview payroll={data.payroll} present={data.present} format={formatBRL} />
      <SavedYearReview data={data} sources={sources} open={onOpenInIR} />
    </>
    : <>
      <PayslipOverview preview={data} format={formatBRL}
        history={<SavedInsights key={prior.map(r => r.id).join(':')} uid={uid} current={data} prior={prior} />} />
      {records[0] && <SavedPayrollChange uid={uid} current={data} record={records[0]} previous={previous} />}
      {records[0] && <SavedAnnualLink uid={uid} recordId={records[0].id} reference={records[0].reference} onOpenInIR={onOpenInIR} />}
    </>;
}

const selectClass = 'mt-1 block min-h-11 w-full min-w-0 rounded-xl border border-quantum-border bg-quantum-card px-3 text-base font-semibold text-quantum-fg';
function Periods({ uid, mode, rows, onOpenInIR }: Props & { rows: SavedMonth[] }) {
  const annual = mode === 'annual';
  const periodOf = (row: SavedMonth) => annual ? row.reference.slice(0, 4) : row.reference;
  const periods = [...new Set(rows.map(periodOf))];
  const [period, setPeriod] = useState(periods[0]!);
  const [source, setSource] = useState(rows[0]!.source);
  const matches = rows.filter(row => periodOf(row) === period);
  const sources = new Map(matches.map(row => [row.source, row.label]));
  const records = matches.filter(row => row.source === source);
  // O índice vem do mais novo para o mais antigo.
  const prior = annual ? [] : rows.filter(row => row.source === source && row.reference < period).slice(0, 12);
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3 border-t border-quantum-border pt-3">
      <label className="min-w-36 max-sm:flex-1 text-sm text-quantum-fgMuted">{annual ? 'Ano de análise' : 'Competência'}
        <select className={selectClass} value={period} onChange={event => {
          const next = event.currentTarget.value;
          const available = rows.filter(row => periodOf(row) === next);
          setPeriod(next);
          if (!available.some(row => row.source === source)) setSource(available[0]!.source);
        }}>
          {periods.map(p => <option key={p} value={p}>{monthLabel(p)}</option>)}
        </select>
      </label>
      {sources.size > 1 ? <label className="min-w-0 max-w-full max-sm:w-full text-sm text-quantum-fgMuted">Fonte pagadora
        <select className={selectClass} value={source} onChange={e => setSource(e.currentTarget.value)}>
          {[...sources].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label> : <p className="min-w-0 break-words pb-3 text-sm text-quantum-fgMuted">{sources.get(source)}</p>}
    </div>
    <SavedDetails key={records.map(row => row.id).join(':')} uid={uid} mode={mode} records={records} prior={prior} previous={prior[0]} sources={sources.size} onOpenInIR={onOpenInIR} />
  </div>;
}

function SavedIndex(props: Props) {
  const { result, retry } = useRequest(signal => loadMonthIndex(props.uid, signal));
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  return result.value.length ? <Periods {...props} rows={result.value} />
    : <div className="space-y-4">
      <p className="text-sm text-quantum-fgMuted">Nenhuma folha salva. Importe um PDF para começar.</p>
      <PayrollExample mode={props.mode} />
    </div>;
}

export default function SavedPayrollView(props: Props) {
  return <SavedIndex key={props.uid + ':' + props.mode} {...props} />;
}


type AnnualLinkProps = Pick<Props, 'uid' | 'onOpenInIR'> & { recordId: string; reference: string };

// Somente a competência confirmada identifica a fonte. Não escolher a primeira do ano.
function LinkedYear({ uid, recordId, reference, onOpenInIR }: AnnualLinkProps) {
  const { result, retry } = useRequest(signal => loadMonthIndex(uid, signal));
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  const selected = result.value.find(row => row.id === recordId && row.reference === reference);
  if (!selected) return <p role="alert">Esta versão não está no histórico atual. Reabra a ficha anual para conferir.</p>;
  const year = result.value.filter(row => row.reference.slice(0, 4) === reference.slice(0, 4));
  const records = year.filter(row => row.source === selected.source);
  return <SavedDetails uid={uid} records={records} mode="annual" sources={new Set(year.map(row => row.source)).size} onOpenInIR={onOpenInIR} />;
}

export function SavedAnnualLink(props: AnnualLinkProps) {
  const [open, setOpen] = useState(false);
  return <div className="min-w-0 space-y-3">
    <button type="button" aria-expanded={open} className="min-h-11 rounded-xl bg-quantum-accentDim px-4 text-sm font-semibold text-quantum-accent"
      onClick={() => setOpen(value => !value)}>
      {open ? 'Ocultar ficha anual' : 'Ver ficha anual e preparar IR'} · {props.reference.slice(0, 4)}
    </button>
    {open && <LinkedYear key={props.uid + ':' + props.recordId} {...props} />}
  </div>;
}
