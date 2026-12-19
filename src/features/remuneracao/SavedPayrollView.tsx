import { useEffect, useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { AnnualOverview } from './AnnualPayrollPanel';
import PayslipOverview from './PayslipOverview';
import { loadMonthIndex, loadSavedMonths, savedYear, type SavedMonth } from './savedPayroll';

import AnnualEarningsCompositionPanel from './AnnualEarningsCompositionPanel';
import AnnualTaxSummaryPanel from './AnnualTaxSummaryPanel';
import { emptyEarningClassification } from './annualEarningsComposition';
import { emptyIncomeTaxClassification, emptyTaxClassification, type AnnualTaxSummary } from './annualTaxSummary';

type Props = {
  uid: string;
  mode: 'annual' | 'monthly';
  onOpenInIR?: ((summary: AnnualTaxSummary) => void) | undefined;
};

// O componente pai é remontado pela chave das folhas. As escolhas não
// acompanham outra fonte, competência ou sessão.
function SavedTaxReview({ data, sources, open }: {
  data: ReturnType<typeof savedYear>; sources: number; open: (summary: AnnualTaxSummary) => void;
}) {
  const [earnings, setEarnings] = useState(emptyEarningClassification);
  const [tax, setTax] = useState(emptyTaxClassification);
  const [income, setIncome] = useState(emptyIncomeTaxClassification);
  const { payroll, present } = data;
  return <details className="space-y-3">
    <summary className="cursor-pointer py-3 font-semibold text-quantum-accent">
      Preparar Imposto de Renda · {payroll.year}
    </summary>
    <p className="text-sm">Confira os tipos de provento, a tributação e os descontos antes de simular.
      {' '}A consulta considera apenas a fonte selecionada e os {present.size} meses salvos.
      {sources > 1 && ' Há outras fontes neste ano. Elas não foram somadas.'}</p>
    <AnnualEarningsCompositionPanel payroll={payroll} present={present} classification={earnings} onClassificationChange={setEarnings} />
    <AnnualTaxSummaryPanel payroll={payroll} earnings={earnings.choices} classification={tax} onClassificationChange={setTax}
      income={income} onIncomeChange={setIncome}
      onOpenInIR={summary => open({ ...summary, savedCoverage: { months: present.size, sources } })} />
  </details>;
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

function SavedDetails({ uid, records, mode, sources, onOpenInIR }: Props & { records: SavedMonth[]; sources: number }) {
  const { result, retry } = useRequest(async signal => {
    const sheets = await loadSavedMonths(uid, records, signal);
    return mode === 'annual' ? savedYear(sheets) : sheets[0]!;
  });
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  const data = result.value;
  return 'payroll' in data
    ? <>
      <AnnualOverview payroll={data.payroll} present={data.present} format={formatBRL} />
      {onOpenInIR && <SavedTaxReview data={data} sources={sources} open={onOpenInIR} />}
    </>
    : <PayslipOverview preview={data} format={formatBRL} />;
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
  return <div className="space-y-4">
    <div className="flex flex-wrap items-end gap-3">
      <label className="min-w-36 text-sm text-quantum-fgMuted">{annual ? 'Ano de análise' : 'Competência'}
        <select className={selectClass} value={period} onChange={event => {
          const next = event.currentTarget.value;
          const available = rows.filter(row => periodOf(row) === next);
          setPeriod(next);
          if (!available.some(row => row.source === source)) setSource(available[0]!.source);
        }}>
          {periods.map(p => <option key={p} value={p}>{p.split('-').reverse().join('/')}</option>)}
        </select>
      </label>
      {sources.size > 1 ? <label className="min-w-0 max-w-full text-sm text-quantum-fgMuted">Fonte pagadora
        <select className={selectClass} value={source} onChange={e => setSource(e.currentTarget.value)}>
          {[...sources].map(([id, name]) => <option key={id} value={id}>{name}</option>)}
        </select>
      </label> : <p className="min-w-0 break-words pb-3 text-sm text-quantum-fgMuted">{sources.get(source)}</p>}
    </div>
    <SavedDetails key={records.map(row => row.id).join(':')} uid={uid} mode={mode} records={records} sources={sources.size} onOpenInIR={onOpenInIR} />
  </div>;
}

function SavedIndex(props: Props) {
  const { result, retry } = useRequest(signal => loadMonthIndex(props.uid, signal));
  if (result.status !== 'ready') return <Pending status={result.status} retry={retry} />;
  return result.value.length ? <Periods {...props} rows={result.value} />
    : <p className="text-sm text-quantum-fgMuted">Nenhuma folha salva. Importe um PDF para começar.</p>;
}

export default function SavedPayrollView(props: Props) {
  return <SavedIndex key={props.uid + ':' + props.mode} {...props} />;
}
