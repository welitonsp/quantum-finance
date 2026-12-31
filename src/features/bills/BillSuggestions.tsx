import { lazy, Suspense, useMemo, useState } from 'react';
import { Check, Undo2 } from 'lucide-react';
import { useRecurring } from '../../hooks/useRecurring';
import { BottomSheet } from '../../shared/components/ui/BottomSheet';
import { ModuleLoading, moduleCard, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, type Centavos } from '../../shared/types/money';
import type { Account, RecurringTask } from '../../shared/types/transaction';
import { billName, billToTask, isBillTracked, type DetectedBill } from '../recurring/detectedBills';
import { ASK_AGAIN_DAYS, readAskLater, writeAskLater, writeHidden } from '../recurring/hiddenBills';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { shortDate } from './bills';
import { billsToAsk } from './billSuggestions';
import type { DebtSources } from './useMonthlyDebts';

const SuggestedBillForm = lazy(() => import('./SuggestedBillForm'));

interface Props {
  uid: string;
  sources: DebtSources;
  accounts: Account[];
  hidden: readonly string[];
  onHidden: (keys: string[]) => void;
  /** Depois de cadastrar ou desfazer: recarrega as contas da tela. */
  onChanged: () => Promise<unknown>;
  onOpenDebts: () => void;
}

const link = 'min-h-11 rounded px-1 text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent';

function daysFrom(iso: string, days: number): string {
  return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + days)).toISOString().slice(0, 10);
}

/**
 * Pergunta, uma por vez, se a conta que se repete no extrato deve entrar em Contas a
 * pagar. Só grava com o toque da pessoa; a conta entra sem lançar sozinha, porque o
 * extrato já traz o pagamento.
 */
export function BillSuggestions({ uid, sources, accounts, hidden, onHidden, onChanged, onOpenDebts }: Props) {
  const { addRecurring, removeRecurring } = useRecurring(uid);
  const [askLater, setAskLater] = useState(readAskLater);
  const [editing, setEditing] = useState<DetectedBill | null>(null);
  const [saved, setSaved] = useState<{ key: string; name: string; id: string | undefined; task: Omit<RecurringTask, 'id'> } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const today = todayLocalISO();

  const questions = useMemo(() => {
    if (sources.status !== 'ready') return [];
    const debts = sources.debts.filter(d => d.active && d.remainingCents > 0 && !isPayrollLoanDebt(d));
    return billsToAsk({ today, tasks: sources.tasks, debts, transactions: sources.transactions, hiddenKeys: hidden }, askLater)
      // A recém-cadastrada some já, sem esperar a lista recarregar.
      .filter(bill => bill.key !== saved?.key);
  }, [sources, hidden, askLater, today, saved]);
  const bill = questions[0];

  const hide = (key: string) => { const next = [...hidden, key]; writeHidden(next); onHidden(next); };

  const save = async (from: DetectedBill, task: Omit<RecurringTask, 'id'>) => {
    const id = await addRecurring(task);
    setSaved({ key: from.key, name: task.description, id, task });
    // Nome e valor trocados: nada mais liga a conta ao extrato, e ela seria perguntada de novo.
    if (!isBillTracked(from, [task])) hide(from.key);
    void onChanged();
  };

  const act = async (action: () => Promise<void>, message: string) => {
    if (busy) return;
    setBusy(true);
    setError('');
    try { await action(); } catch { setError(message); } finally { setBusy(false); }
  };

  const undo = () => act(async () => {
    if (!saved?.id) return;
    await removeRecurring(saved.id);
    if (hidden.includes(saved.key)) { const next = hidden.filter(k => k !== saved.key); writeHidden(next); onHidden(next); }
    setSaved(null);
    void onChanged();
  }, 'Não foi possível desfazer. Você pode excluir a conta em Contas cadastradas.');

  const later = (key: string) => {
    const next = { ...askLater, [key]: daysFrom(today, ASK_AGAIN_DAYS) };
    writeAskLater(next);
    setAskLater(next);
  };

  if (!bill && !saved && !editing) return null;
  const name = bill ? billName(bill.label) : '';

  return (
    <section aria-label="Cadastrar conta que se repete" data-testid="pergunta-conta" className={`${moduleCard} min-w-0 space-y-3 p-4 sm:p-5`}>
      {saved && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 text-sm text-quantum-fg">
          <p className="flex min-w-0 items-start gap-2">
            <Check aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-[var(--q-badge-success-fg)]" />
            <span className="min-w-0 [overflow-wrap:anywhere]">
              {saved.name} está em Contas a pagar. Próximo vencimento: {shortDate(saved.task.startDate ?? today)}.
            </span>
          </p>
          {saved.id && (
            <button type="button" disabled={busy} onClick={() => { void undo(); }} className={moduleSecondaryButton}>
              <Undo2 className="h-4 w-4" aria-hidden="true" /> Desfazer
            </button>
          )}
        </div>
      )}

      {bill && (
        <div className={`space-y-3 ${saved ? 'border-t border-quantum-border pt-3' : ''}`}>
          <div className="flex items-start justify-between gap-3">
            <h2 className="min-w-0 text-sm font-semibold text-quantum-fg [overflow-wrap:anywhere]">Cadastrar {name} em Contas a pagar?</h2>
            {questions.length > 1 && <p className="shrink-0 text-[13px] text-quantum-fgMuted">1 de {questions.length}</p>}
          </div>
          <div className="space-y-1 text-[13px] text-quantum-fgMuted">
            <p>
              Aparece no seu extrato em {bill.months} meses, por volta do dia {bill.typicalDay}, e custa cerca de{' '}
              <span className="font-semibold tabular-nums text-quantum-fg">{formatBRL(bill.typicalCents as Centavos)}</span>.
              {bill.lastCents !== bill.typicalCents && <> O último pagamento foi de {formatBRL(bill.lastCents as Centavos)}, em {shortDate(bill.lastDate)}.</>}
            </p>
            <p>Você vê a conta antes de vencer e confirma cada pagamento. Nada é lançado sozinho.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={busy} className={modulePrimaryButton}
              onClick={() => { void act(() => save(bill, { ...billToTask(bill, today), description: name }), 'Não foi possível cadastrar a conta. Nada foi gravado; tente de novo.'); }}>
              {busy ? 'Salvando...' : 'Cadastrar'}
            </button>
            <button type="button" disabled={busy} onClick={() => setEditing(bill)} className={moduleSecondaryButton}>Mudar antes</button>
          </div>
          <div className="-mb-2 -ml-1 flex flex-wrap gap-x-4">
            <button type="button" disabled={busy} onClick={() => later(bill.key)} className={link}>Agora não</button>
            <button type="button" disabled={busy} onClick={() => hide(bill.key)} className={link}>Não é conta</button>
            <button type="button" disabled={busy} onClick={onOpenDebts} className={link}>É uma dívida</button>
          </div>
        </div>
      )}
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}

      <BottomSheet open={editing !== null} onClose={() => setEditing(null)} title="Nova conta">
        {editing && (
          <Suspense fallback={<ModuleLoading label="Abrindo a conta" />}>
            <SuggestedBillForm uid={uid} accounts={accounts} cards={sources.cards}
              initial={{ ...billToTask(editing, today), description: billName(editing.label) }}
              onSave={task => save(editing, task)} onDone={() => setEditing(null)} />
          </Suspense>
        )}
      </BottomSheet>
    </section>
  );
}
