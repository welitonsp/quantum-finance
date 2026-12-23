import { useMemo, useState } from 'react';
import { CalendarCheck, Pause, Play, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { isRecurringIncome, recurringCents, summarizeRecurring } from '../../lib/recurringSummary';
import { ModuleEmpty, ModuleLoading, SummaryTile, SummaryTiles, moduleCard } from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import type { Account, CreditCard, RecurringTask, Transaction } from '../../shared/types/transaction';
import DetectedBillsPanel from '../recurring/DetectedBillsPanel';
import { shortDate } from './bills';

interface Props {
  tasks: RecurringTask[];
  loading: boolean;
  failed: boolean;
  accounts: Account[];
  cards: CreditCard[];
  transactions?: Transaction[];
  onToggle: (task: RecurringTask) => Promise<void>;
  onDelete: (task: RecurringTask) => void;
  onTrack: (task: Omit<RecurringTask, 'id'>) => Promise<string | undefined>;
  onUntrack: (id: string) => Promise<void>;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const RULE_LABEL = { nenhum: '', postergar: 'próximo dia útil', antecipar: 'dia útil anterior' } as const;
const iconButton = 'grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent disabled:opacity-50';
const fullDate = (iso: string) => `${shortDate(iso)}/${iso.slice(0, 4)}`;

/** Conta de uma vez só: começa e termina no próprio vencimento. */
export function isOneOff(task: Pick<RecurringTask, 'startDate' | 'endDate'>): boolean {
  return !!task.endDate && task.startDate === task.endDate;
}

export function taskSchedule(task: RecurringTask): string {
  if (isOneOff(task)) return `Uma vez, em ${fullDate(task.startDate!)}`;
  const when = task.frequency === 'anual'
    ? `Todo ano, ${task.dueDay} de ${MONTHS[(task.dueMonth ?? 1) - 1] ?? ''}`
    : `Todo mês, dia ${task.dueDay}`;
  const rule = RULE_LABEL[task.businessDayRule ?? 'nenhum'];
  return `${when}${rule ? ` (${rule})` : ''}${task.endDate ? `, até ${fullDate(task.endDate)}` : ''}`;
}

/** Tudo o que está cadastrado: quanto custa por mês, como cada conta é paga, pausar e excluir. */
export function RegisteredBills({ tasks, loading, failed, accounts, cards, transactions, onToggle, onDelete, onTrack, onUntrack }: Props) {
  const today = todayLocalISO();
  const [busy, setBusy] = useState('');
  const { bills, incomes, monthlyCents, yearlyCents } = useMemo(() => {
    const order = (t: RecurringTask) => (t.active === false ? 1 : 0);
    // Conta avulsa já paga ou excluída da lista do mês não volta aqui.
    const listed = tasks.filter(t => !isOneOff(t) || !t.lastExecutedMonth)
      .sort((a, b) => order(a) - order(b) || a.description.localeCompare(b.description, 'pt-BR'));
    const repeating = tasks.filter(t => !isOneOff(t) && !(t.endDate && t.endDate < today));
    return {
      bills: listed.filter(t => !isRecurringIncome(t)),
      incomes: listed.filter(isRecurringIncome),
      // Conta que ainda vai começar já entra no custo por mês; a encerrada, não.
      monthlyCents: summarizeRecurring(repeating.map(({ startDate: _start, endDate: _end, ...t }) => t)).despesaMensalCents,
      yearlyCents: summarizeRecurring(repeating).despesaAnualCents,
    };
  }, [tasks, today]);

  const paidBy = (task: RecurringTask) => {
    if (isRecurringIncome(task)) return 'entra sozinha';
    if (task.cardId) return `no cartão ${cards.find(c => c.id === task.cardId)?.name ?? ''}`.trim();
    const account = accounts.find(a => a.id === task.accountId)?.name;
    return `${task.autoPost === false ? 'você paga' : 'débito automático'}${account ? `, ${account}` : ''}`;
  };
  const state = (task: RecurringTask) => {
    if (task.active === false) return 'Pausada';
    if (task.endDate && task.endDate < today && !isOneOff(task)) return 'Encerrada';
    if (task.startDate && task.startDate > today && !isOneOff(task)) return `Começa em ${fullDate(task.startDate)}`;
    return '';
  };

  const toggle = async (task: RecurringTask) => {
    setBusy(task.id);
    try {
      await onToggle(task);
      toast.success(task.active === false ? 'Conta reativada.' : 'Conta pausada.');
    } catch {
      toast.error('Não foi possível concluir. Tente de novo.');
    } finally {
      setBusy('');
    }
  };

  const list = (title: string, items: RecurringTask[], testId: string) => items.length > 0 && (
    <section aria-label={title} data-testid={testId} className={`${moduleCard} overflow-hidden`}>
      <h2 className="border-b border-quantum-border px-4 py-3 text-sm font-semibold text-quantum-fg">{title}</h2>
      <ul>
        {items.map(task => (
          <li key={task.id} className="flex items-center gap-3 border-t border-quantum-border px-4 py-3 first:border-t-0">
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-quantum-fg [overflow-wrap:anywhere]">{task.description}</p>
              <p className="mt-0.5 text-xs text-quantum-fgMuted">{taskSchedule(task)} · {paidBy(task)}</p>
              {state(task) && <p className="mt-0.5 text-[13px] font-medium text-[var(--q-badge-warning-fg)]">{state(task)}</p>}
            </div>
            <div className="flex shrink-0 flex-col items-end sm:flex-row sm:items-center sm:gap-3">
              <p className="text-right text-[15px] font-semibold tabular-nums text-quantum-fg">{formatBRL(recurringCents(task))}</p>
              <div className="flex items-center">
                <button type="button" disabled={busy === task.id} onClick={() => { void toggle(task); }} className={iconButton}
                  aria-label={`${task.active === false ? 'Reativar' : 'Pausar'} ${task.description}`}>
                  {task.active === false ? <Play className="h-4 w-4" aria-hidden="true" /> : <Pause className="h-4 w-4" aria-hidden="true" />}
                </button>
                <button type="button" onClick={() => onDelete(task)} aria-label={`Excluir ${task.description}`} className={iconButton}>
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );

  if (loading) return <ModuleLoading label="Carregando contas" />;

  return (
    <>
      {failed && <p role="alert" className={`${moduleCard} p-4 text-sm text-quantum-fg`}>Não foi possível atualizar as contas cadastradas. A lista pode estar incompleta.</p>}
      {monthlyCents > 0 && (
        <SummaryTiles columns={2} testId="cadastradas-resumo">
          <SummaryTile label="Por mês" value={formatBRL(monthlyCents)} mono />
          <SummaryTile label="Por ano" value={formatBRL(yearlyCents)} mono />
        </SummaryTiles>
      )}
      {list('Contas', bills, 'contas-cadastradas')}
      {list('Receitas fixas', incomes, 'receitas-cadastradas')}
      {bills.length + incomes.length === 0 && !failed && (
        <ModuleEmpty icon={CalendarCheck} message="Nenhuma conta cadastrada." hint="Toque em Nova conta, ou acompanhe uma das que o app achou nos seus extratos." />
      )}
      {transactions && transactions.length > 0 && (
        <DetectedBillsPanel transactions={transactions} existingTasks={tasks} onTrack={onTrack} onUntrack={onUntrack} />
      )}
    </>
  );
}
