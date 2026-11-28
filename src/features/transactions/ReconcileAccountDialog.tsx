// Fechamento do mês de uma conta: o usuário informa o saldo do extrato e vê a
// diferença para o saldo do app na mesma data (calculado no servidor).
import { useId, useState } from 'react';
import { X, CheckCircle2, AlertTriangle } from 'lucide-react';
import { formatBRL, toCentavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import {
  reconcileAccountSupabase,
  type ReconciliationResult,
} from '../../shared/services/supabase/reconciliationSupabase';

interface Props {
  account: Account;
  onClose: () => void;
}

/** Mês anterior ao de hoje em YYYY-MM: o caso comum é fechar o mês que acabou. */
export function previousMonthISO(today: Date = new Date()): string {
  const d = new Date(today.getFullYear(), today.getMonth() - 1, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function formatDateBR(iso: string): string {
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

export default function ReconcileAccountDialog({ account, onClose }: Props) {
  const fieldId = useId();
  const now = new Date();
  const thisMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const [month, setMonth] = useState(previousMonthISO(now));
  const [statement, setStatement] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ReconciliationResult | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setResult(null);
    let cents;
    try {
      cents = toCentavos(statement);
    } catch {
      setError('Informe o saldo do extrato, por exemplo 1.234,56.');
      return;
    }
    setBusy(true);
    try {
      setResult(await reconcileAccountSupabase(account.id, month, cents));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível conferir o extrato agora.');
    } finally {
      setBusy(false);
    }
  };

  const closed = result !== null && result.differenceCents === 0;

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={`${fieldId}-title`}>
      <div className="absolute inset-0 bg-quantum-card/60 backdrop-blur-sm" onClick={onClose} aria-hidden="true" />
      <div className="bg-white dark:bg-quantum-card w-full max-w-md rounded-3xl p-6 relative z-10 shadow-2xl border dark:border-quantum-border">
        <div className="flex items-center justify-between mb-4">
          <h3 id={`${fieldId}-title`} className="text-lg font-bold text-quantum-fg">Fechar o mês · {account.name}</h3>
          <button onClick={onClose} className="p-1.5 text-quantum-fgMuted hover:text-quantum-fg rounded-lg" aria-label="Fechar"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-xs text-quantum-fgMuted mb-4">
          Digite o saldo que o extrato do banco mostra no último dia do mês (no mês atual, o saldo de hoje).
          O app compara com o saldo calculado pelos lançamentos.
        </p>
        <form onSubmit={e => void submit(e)} className="space-y-4">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${fieldId}-month`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Mês</label>
              <input
                id={`${fieldId}-month`} type="month" required value={month} max={thisMonth}
                onChange={e => setMonth(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
              />
            </div>
            <div>
              <label htmlFor={`${fieldId}-statement`} className="block text-xs font-bold text-quantum-fgMuted uppercase tracking-wider mb-2">Saldo do extrato (R$)</label>
              <input
                id={`${fieldId}-statement`} type="text" inputMode="decimal" required placeholder="0,00" value={statement}
                onChange={e => setStatement(e.target.value)}
                className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg font-mono"
              />
            </div>
          </div>
          <button type="submit" disabled={busy} className="w-full bg-quantum-accent text-white font-bold py-3 rounded-xl disabled:opacity-50">
            {busy ? 'Conferindo...' : 'Conferir'}
          </button>
        </form>

        {error && <p role="alert" className="mt-4 text-sm text-red-500">{error}</p>}

        {result && (
          <div role="status" className={`mt-4 rounded-2xl border p-4 ${closed ? 'border-emerald-500/30 bg-emerald-500/10' : 'border-amber-500/30 bg-amber-500/10'}`}>
            <p className={`flex items-center gap-2 text-sm font-bold ${closed ? 'text-emerald-500' : 'text-amber-500'}`}>
              {closed ? <CheckCircle2 className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}
              {closed ? 'Mês fechado: o saldo bate com o extrato.' : `Diferença de ${formatBRL(Math.abs(result.differenceCents))}`}
            </p>
            <p className="text-xs text-quantum-fgMuted mt-2">
              Em {formatDateBR(result.referenceDate)} o app calcula {formatBRL(result.computedCents)}.
              {!closed && (result.differenceCents > 0
                ? ' O extrato tem mais dinheiro: falta lançar alguma entrada ou há uma saída a mais.'
                : ' O extrato tem menos dinheiro: falta lançar alguma saída ou há uma entrada a mais.')}
            </p>
            {result.pendingCount > 0 && (
              <p className="text-xs text-quantum-fgMuted mt-1">
                {result.pendingCount === 1 ? '1 lançamento do mês ainda não foi conferido.' : `${result.pendingCount} lançamentos do mês ainda não foram conferidos.`}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
