// Aviso na tela Hoje enquanto o mês passado não foi conferido com o extrato, ou
// quando a conferência mostrou diferença. "Agora não" esconde por uma semana.
import { lazy, Suspense, useCallback, useEffect, useState } from 'react';
import { ClipboardCheck } from 'lucide-react';
import type { Account } from '../../shared/types/transaction';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { moduleCard, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { readMonthReconciliations } from '../../shared/services/supabase/reconciliationSupabase';
import { previousMonthISO, saoPauloDate } from '../../shared/lib/reconciliationMonth';
import { accountsToClose } from './model/monthClose';

const ReconcileAccountDialog = lazy(() => import('../transactions/ReconcileAccountDialog'));

const DISMISS_KEY = 'qf:fechar-mes:adiado-ate';
const SNOOZE_DAYS = 7;

function readSnooze(): string {
  try { return localStorage.getItem(DISMISS_KEY) ?? ''; } catch { return ''; }
}

export function MonthCloseNotice({ uid, accounts }: { uid: string; accounts: readonly Account[] }) {
  const month = previousMonthISO();
  const today = saoPauloDate.format(new Date());
  const [snoozedUntil, setSnoozedUntil] = useState(readSnooze);
  const [done, setDone] = useState<{ uid: string; month: string; byAccount: Map<string, Centavos> } | null>(null);
  const [open, setOpen] = useState<Account | null>(null);

  // Sem a leitura confirmada, não avisa: melhor calar do que cobrar o que já foi feito.
  const load = useCallback(async () => {
    try {
      return { uid, month, byAccount: await readMonthReconciliations(month) };
    } catch {
      return null;
    }
  }, [uid, month]);

  useEffect(() => {
    let active = true;
    void load().then(value => { if (active) setDone(value); });
    return () => { active = false; };
  }, [load]);

  const ready = done?.uid === uid && done.month === month;
  const pending = ready ? accountsToClose(accounts, done.byAccount, month) : [];
  if (!open && (pending.length === 0 || snoozedUntil > today)) return null;

  const snooze = () => {
    const until = saoPauloDate.format(new Date(Date.now() + SNOOZE_DAYS * 86_400_000));
    try { localStorage.setItem(DISMISS_KEY, until); } catch { /* sem armazenamento */ }
    setSnoozedUntil(until);
  };
  const close = () => {
    setOpen(null);
    void load().then(value => { if (value) setDone(value); });
  };
  const monthName = new Date(`${month}-15T12:00:00Z`).toLocaleDateString('pt-BR', { month: 'long', timeZone: 'UTC' });

  return (
    <>
      {pending.length > 0 && (
        <section aria-labelledby="fechar-mes-titulo" data-testid="month-close" className={`${moduleCard} space-y-3 p-4`}>
          <div className="flex items-start gap-3">
            <ClipboardCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
            <div className="min-w-0 flex-1">
              <h2 id="fechar-mes-titulo" className="text-sm font-semibold text-quantum-fg">Confira o saldo de {monthName}</h2>
              <p className="text-xs text-quantum-fgMuted">Compare com o saldo do extrato no último dia do mês para achar o que faltou lançar.</p>
            </div>
          </div>
          <ul className="divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg">
            {pending.map(({ account, differenceCents }) => (
              <li key={account.id} className="flex items-center justify-between gap-3 px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-quantum-fg">{account.name}</p>
                  <p className="text-xs text-quantum-fgMuted">
                    {differenceCents === null ? 'Ainda não conferida' : `Diferença de ${formatBRL(Math.abs(differenceCents))}`}
                  </p>
                </div>
                <button type="button" onClick={() => setOpen(account)} aria-label={`Conferir ${account.name}`} className={`${moduleSecondaryButton} min-h-11 shrink-0 px-4 text-sm`}>
                  Conferir
                </button>
              </li>
            ))}
          </ul>
          <button type="button" onClick={snooze} className={`${moduleSecondaryButton} min-h-11 px-4 text-sm`}>Agora não</button>
        </section>
      )}
      {open && (
        <Suspense fallback={null}>
          <ReconcileAccountDialog account={open} onClose={close} />
        </Suspense>
      )}
    </>
  );
}
