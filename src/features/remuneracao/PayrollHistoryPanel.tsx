import { useEffect, useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import { listSavedPayroll, type SavedPayrollRow } from './payrollHistory';
import { useAccounts } from '../../hooks/useAccounts';
import PayrollNetLaunch from './PayrollNetLaunch';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';

type State = { kind: 'loading' | 'unavailable' } | { kind: 'ready'; rows: SavedPayrollRow[] };

export default function PayrollHistoryPanel({ uid, version, format }: { uid: string; version: number; format: (value: Centavos) => string }) {
  const [attempt, setAttempt] = useState(0);
  const [state, setState] = useState<State>({ kind: 'loading' });
  const { accounts } = useAccounts(uid);
  useEffect(() => {
    const controller = new AbortController();
    const complete = (value: State) => { if (!controller.signal.aborted) setState(value); };
    void listSavedPayroll(uid, controller.signal)
      .then(rows => complete({ kind: 'ready', rows }), () => complete({ kind: 'unavailable' }));
    return () => controller.abort();
  }, [uid, version, attempt]);
  return <section aria-label="Histórico da folha" className={`space-y-2 ${moduleCard} p-4 text-sm`}>
    <h3 className="font-semibold">Histórico da folha</h3>
    {state.kind === 'loading' && <p role="status">Consultando folhas salvas…</p>}
    {state.kind === 'unavailable' && <>
      <p role="alert">Não foi possível consultar o histórico. Seus registros não foram alterados.</p>
      <button type="button" onClick={() => { setState({ kind: 'loading' }); setAttempt(v => v + 1); }}
        className={moduleSecondaryButton}>Tentar de novo</button>
    </>}
    {state.kind === 'ready' && (state.rows.length ? <>
      <p className="text-quantum-fgMuted">Até 12 registros recentes. Valores da folha não comprovam depósito na conta.</p>
      <ul className="divide-y divide-quantum-border">
        {state.rows.map(row => <li key={row.id} className="space-y-1 py-2">
          <p className="font-medium">{row.competence.slice(0, 7).split('-').reverse().join('/')} · {row.label} · versão {row.revision}</p>
          <p className="tabular-nums">Bruto {format(row.gross)} · Descontos {format(row.withheld)} · Líquido {format(row.net)}</p>
          {row.net > 0 && <details>
            <summary className="cursor-pointer text-quantum-fgMuted">Lançar o líquido em Movimentações</summary>
            <div className="pt-2"><PayrollNetLaunch uid={uid} record={row} accounts={accounts} format={format} /></div>
          </details>}
        </li>)}
      </ul>
    </> : <p>Nenhuma folha salva no histórico.</p>)}
  </section>;
}
