import { FileText, ChartColumn, FileUp } from 'lucide-react';
import { useId, useRef, useState, type ChangeEvent } from 'react';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { fromCentavos, type Centavos } from '../../shared/types/money';
import AnnualPayrollPanel from './AnnualPayrollPanel';
import AnnualPayrollReportPanel from './AnnualPayrollReportPanel';
import type { RhnetDocument, RhnetPreview } from './readRhnetPayslip';
import PayrollDeductionsReview from './PayrollDeductionsReview';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { compareAnnualToPayslip } from './compareAnnualToPayslip';
import { compareRhnetPayslips } from './compareRhnetPayslips';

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
  return <fieldset className="mt-4 space-y-2 rounded-lg border border-quantum-fgMuted/25 p-3">
    <legend className="px-1 text-sm font-semibold">Por que o líquido mudou?</legend>
    <label htmlFor={inputId} className="block text-sm">Selecionar outro mês em PDF</label>
    <input id={inputId} type="file" accept="application/pdf,.pdf" className="block max-w-full text-sm"
      onChange={event => { if (event.currentTarget.files?.length) setConfirmed(false); void read(event); }} />
    {state.type === 'loading' && <p role="status">Conferindo o segundo PDF…</p>}
    {state.type === 'error' && <p role="alert" className="text-sm">{state.message}</p>}
    {state.type !== 'idle' && <button type="button" onClick={() => { clear(); setConfirmed(false); }} className="rounded border border-quantum-fgMuted px-3 py-2 text-sm">Limpar comparação</button>}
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
  return <fieldset className="space-y-2 rounded-lg border border-quantum-fgMuted/25 p-3 text-sm">
    <legend className="px-1 font-semibold">Conferir ficha com contracheque</legend>
    <p className="text-quantum-fgMuted">Compare os valores da mesma folha. Esta conferência não junta os documentos, não confirma depósito nem faz lançamentos.</p>
    <label htmlFor={inputId} className="block">Selecionar contracheque mensal para conferência</label>
    <input id={inputId} type="file" accept="application/pdf,.pdf" className="block max-w-full"
      onChange={event => { if (event.currentTarget.files?.length) setConfirmed(false); void read(event); }} />
    {state.type === 'loading' && <p role="status">Lendo o contracheque…</p>}
    {state.type === 'error' && <p role="alert">{state.message}</p>}
    {state.type === 'ready' && state.document.kind === 'annual' && <p role="alert">Selecione um contracheque mensal, não outra ficha anual.</p>}
    {state.type !== 'idle' && <button type="button" className="rounded border border-quantum-fgMuted px-3 py-2"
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

function Reader() {
  const inputId = useId();
  const input = useRef<HTMLInputElement>(null);
  const { state, read, clear } = useLocalPayslip();
  const document = state.type === 'ready' ? state.document : null;
  const preview = document?.kind === 'monthly' ? document.preview : null;
  return <>
    <div className="rounded-2xl border border-quantum-fgMuted/30 p-4 sm:p-6">
      <label htmlFor={inputId} className="flex items-center gap-2 text-sm font-semibold">
        <FileUp aria-hidden="true" size={18} /> Selecionar contracheque em PDF ou ficha anual
      </label>
      <input ref={input} id={inputId} type="file" accept="application/pdf,.pdf" onChange={read}
        className="mt-4 block w-full min-w-0 cursor-pointer rounded-lg text-sm file:mr-3 file:cursor-pointer file:rounded-lg file:border-0 file:bg-quantum-fg file:px-4 file:py-3 file:font-semibold file:text-quantum-bg" />
      <p className="mt-3 text-xs text-quantum-fgMuted">Leitura local do PDF do RHNet. Sair do módulo ou ativar a privacidade limpa a prévia. O saldo permanece igual.</p>
    </div>
    {state.type === 'idle' && <div className="grid gap-4 sm:grid-cols-2">
      <article className="rounded-2xl border border-quantum-fgMuted/20 p-5">
        <FileText aria-hidden="true" size={20} />
        <h2 className="mt-4 font-semibold">Contracheque mensal</h2>
        <p className="mt-1 text-sm text-quantum-fgMuted">Confira o líquido, revise os descontos e compare duas folhas para entender o que mudou.</p>
      </article>
      <article className="rounded-2xl border border-quantum-fgMuted/20 p-5">
        <ChartColumn aria-hidden="true" size={20} />
        <h2 className="mt-4 font-semibold">Ficha financeira anual</h2>
        <p className="mt-1 text-sm text-quantum-fgMuted">Acompanhe a evolução mês a mês, separe extras e 13º e exporte relatórios por rubrica.</p>
      </article>
    </div>}
    {state.type === 'loading' && <p role="status">Conferindo as páginas do PDF…</p>}
    {state.type === 'error' && <p role="alert" className="mt-2 text-sm text-quantum-fg">{state.message}</p>}
    {state.type !== 'idle' && <button type="button" onClick={() => { clear(); input.current?.focus(); }} className="mt-3 rounded border border-quantum-fgMuted px-3 py-2 text-sm">
      Limpar conferência
    </button>}
    {document?.kind === 'annual' && <>
      <AnnualPayrollPanel payroll={document.preview} format={format} />
      <AnnualSourceReview annual={document.preview} />
      <AnnualPayrollReportPanel payroll={document.preview} />
    </>}
    {preview && <div className="mt-4 space-y-4">
      <p role="status" className="text-sm font-medium">Totais conferidos até o centavo.</p>
      <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4 [&>div]:rounded-xl [&>div]:border [&>div]:border-quantum-fgMuted/25 [&>div]:p-4 [&_dd]:mt-1 [&_dd]:text-lg [&_dd]:font-semibold [&_dd]:break-words [&_dt]:text-quantum-fgMuted">
        <div><dt>Competência</dt><dd>{monthLabel(preview.reference)}</dd></div>
        <div><dt>Bruto</dt><dd className="tabular-nums">{format(preview.gross)}</dd></div>
        <div><dt>Descontos</dt><dd className="tabular-nums">{format(preview.discounts)}</dd></div>
        <div><dt>Líquido</dt><dd className="tabular-nums">{format(preview.net)}</dd></div>
      </dl>
      <ul aria-label="Rubricas conferidas" className="divide-y divide-quantum-fgMuted/20 text-sm">
        {preview.items.map((item, index) => <li key={`${item.code}-${index}`} className="flex flex-wrap justify-between gap-2 py-2">
          <span>{item.description} <span className="text-quantum-fgMuted">({item.nature}{item.quantity ? ` · ${item.quantity}` : ''})</span></span>
          <span className="tabular-nums">{format(item.cents)}</span>
        </li>)}
      </ul>
      <PayrollDeductionsReview preview={preview} format={format} />
      <Comparison primary={preview} />
    </div>}
  </>;
}

export default function RemuneracaoPanel({ uid }: { uid: string }) {
  const { isPrivacyMode } = usePrivacy();
  const heading = useId();
  return <section aria-labelledby={heading} className="max-w-5xl min-w-0 space-y-5 text-quantum-fg">
    <header>
      <p className="text-xs font-semibold uppercase tracking-widest text-quantum-fgMuted">Folha de pagamento</p>
      <h1 id={heading} className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">Remuneração</h1>
    </header>
    {isPrivacyMode ? <p className="text-sm">A conferência fica oculta no modo privacidade.</p> : <Reader key={uid} />}
  </section>;
}
