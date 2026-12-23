import { useEffect, useState } from 'react';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { useDebts } from '../../hooks/useDebts';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { readPayrollPref } from './payrollPayDay';
import { decimoMonths, nextPayrollPayment, payrollLoanEnds, type PayrollReference } from './payrollReference';
import type { SavedMonth } from './savedPayroll';
import { usePayrollReference } from './usePayrollReference';

const monthLabel = (reference: string) => reference.split('-').reverse().join('/');
const dayLabel = (date: string) => date.split('-').reverse().join('/');

/** 13º encontrado nas últimas 12 folhas salvas da fonte. Ausência não quer dizer que não foi pago. */
function DecimoHistory({ uid, payroll, index }: { uid: string; payroll: PayrollReference; index: readonly SavedMonth[] }) {
  const [state, setState] = useState<{ kind: 'loading' | 'error' } | { kind: 'ready'; read: number; months: { reference: string; cents: Centavos }[] }>({ kind: 'loading' });
  const ids = index.filter(row => row.source === payroll.source).slice(0, 12).map(row => row.id).join(':');
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    const records = index.filter(row => ids.split(':').includes(row.id));
    void import('./savedPayroll').then(({ loadSavedMonths }) => loadSavedMonths(uid, records, signal)).then(
      sheets => { if (!signal.aborted) setState({ kind: 'ready', read: sheets.length, months: decimoMonths(sheets) }); },
      () => { if (!signal.aborted) setState({ kind: 'error' }); },
    );
    return () => controller.abort();
    // `ids` identifica as folhas; `index` acompanha a mesma leitura.
  }, [uid, ids]);
  if (state.kind !== 'ready') return state.kind === 'loading' ? <>Conferindo…</> : <>Não foi possível conferir agora</>;
  if (!state.months.length) return <>Nenhum nas {state.read} folhas salvas mais recentes</>;
  return <>{state.months.map(month => `${monthLabel(month.reference)}: ${formatBRL(month.cents)}`).join(' · ')}</>;
}

/** Planejamento: a renda conferida na folha, sem alterar orçamento, meta ou saldo. */
export default function PayrollReferenceCard({ uid }: { uid: string }) {
  const { isPrivacyMode } = usePrivacy();
  const state = usePayrollReference(uid, !isPrivacyMode);
  const { debts } = useDebts(uid);
  if (isPrivacyMode || state.status === 'off') return null;
  const loans = payrollLoanEnds(debts);
  return <section aria-label="Renda conferida na folha" className={`${moduleCard} space-y-3 p-4 text-sm`}>
    <h2 className="text-sm font-semibold text-quantum-fg">Renda conferida na folha</h2>
    {state.status === 'loading' && <p role="status" className="text-quantum-fgMuted">Consultando folhas salvas…</p>}
    {state.status === 'error' && <p role="alert">Não foi possível consultar as folhas salvas agora.</p>}
    {state.status === 'empty' && <p className="text-quantum-fgMuted">Sem folha salva para usar como base. Salve um contracheque em Remuneração.</p>}
    {state.status === 'ready' && <>
      {state.payrolls.map(payroll => {
        const next = nextPayrollPayment(todayLocalISO(new Date()), payroll, readPayrollPref(uid, payroll.label).day);
        return <dl key={payroll.source} aria-label={payroll.label} className="grid gap-3 sm:grid-cols-3">
          <div className="min-w-0"><dt className="break-words text-quantum-fgMuted">Líquido de {monthLabel(payroll.reference)} · {payroll.label}</dt>
            <dd className="font-semibold tabular-nums text-quantum-fg">{formatBRL(payroll.net)}</dd></div>
          <div><dt className="text-quantum-fgMuted">Próximo pagamento previsto</dt>
            <dd className="font-semibold text-quantum-fg">{next ? dayLabel(next.date) : 'Dia ainda não informado'}</dd></div>
          <div><dt className="text-quantum-fgMuted">13º nas folhas salvas</dt>
            <dd className="font-semibold tabular-nums text-quantum-fg"><DecimoHistory uid={uid} payroll={payroll} index={state.index} /></dd></div>
        </dl>;
      })}
      {loans.length > 0 && <div>
        <h3 className="text-quantum-fgMuted">Consignados da folha</h3>
        <ul className="divide-y divide-quantum-border">
          {loans.map(loan => <li key={loan.debtId} className="flex flex-wrap justify-between gap-2 py-2">
            <span className="min-w-0 break-words">{loan.name}</span>
            <span>{loan.left === 1 ? 'falta 1 parcela' : `faltam ${loan.left} parcelas`}, última prevista em {monthLabel(loan.endMonth)}</span>
          </li>)}
        </ul>
      </div>}
      <p className="text-xs text-quantum-fgMuted">Referência da última folha salva. Não cria lançamento, não muda saldo e não garante o próximo pagamento.</p>
    </>}
  </section>;
}

/** Gêmeo Financeiro: a folha ao lado da receita usada, para conferência. A projeção não muda. */
export function PayrollReferenceLine({ uid }: { uid: string }) {
  const { isPrivacyMode } = usePrivacy();
  const state = usePayrollReference(uid, !isPrivacyMode);
  if (isPrivacyMode || state.status === 'off' || state.status === 'loading') return null;
  if (state.status !== 'ready') return <p className="text-xs text-quantum-fgMuted">{state.status === 'error'
    ? 'Não foi possível consultar a folha salva para comparar.' : 'Sem folha salva para comparar com a receita da projeção.'}</p>;
  return <p className="text-xs text-quantum-fgMuted">
    Última folha salva: {state.payrolls.map(p => `${p.label}, ${monthLabel(p.reference)}, líquido de ${formatBRL(p.net)}`).join('; ')}.
    {' '}É só para conferir com a receita acima. A projeção não usa nem soma este valor.
  </p>;
}
