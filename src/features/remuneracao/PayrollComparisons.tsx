import { useId, useState } from 'react';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { useRhnetReader } from './useRhnetReader';
import { formatPayrollMoney as format, monthLabel } from './payrollDisplay';
import type { Centavos } from '../../shared/types/money';
import { compareAnnualToPayslip } from './compareAnnualToPayslip';
import { compareRhnetPayslips } from './compareRhnetPayslips';

const signed = (value: Centavos) => value > 0 ? `+${format(value)}` : format(value);

export function PayslipComparison({ primary }: { primary: RhnetPreview }) {
  const inputId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const { state, read, clear } = useRhnetReader();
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

export function AnnualSourceReview({ annual }: { annual: AnnualPayroll }) {
  const inputId = useId();
  const [confirmed, setConfirmed] = useState(false);
  const { state, read, clear } = useRhnetReader();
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
