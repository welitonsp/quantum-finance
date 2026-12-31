import { occurrenceRegistered, scheduledDueDate } from '../features/simulation/recurringDueDate';
import { todayLocalISO as localDate } from '../shared/lib/txDate';
import { useEffect, useMemo, useRef, useState } from 'react';
import { usePrivacy } from '../contexts/PrivacyContext';
import { Zap } from 'lucide-react';
import { formatBRL, toCentavos } from '../shared/types/money';
import type { Centavos } from '../shared/types/money';
import type { RecurringTask } from '../shared/types/transaction';
import { ActionConfirmationSheet, type ActionSummaryRow } from '../features/ai-agent/ActionConfirmationSheet';
import { useAgentAction } from '../hooks/useAgentAction';
import { buildProposal } from '../features/ai-agent/proposalBuilders';
import { buildActionQuestion } from '../features/ai-agent/intentRouter';
import type { ActionProposal } from '../shared/schemas/agentSchemas';
import { isIncome } from '../utils/transactionUtils';
import {
  markRecurringExecutedSupabase, occurrenceKeySupabase, occurrenceRef, readRegisteredOccurrences,
} from '../hooks/supabase/recurringOneTouchSupabase';

interface Props {
  uid: string;
  recurringTasks: RecurringTask[];
}

// No Supabase, o servidor guarda toda confirmação e diz se o mês já foi registrado.

interface DueTask {
  task: RecurringTask;
  daysUntilDue: number;
  occurrenceMonth: string;
}

function dueLabel(daysUntilDue: number): string {
  if (daysUntilDue < 0) return 'Atrasado';
  if (daysUntilDue === 0) return 'Hoje';
  if (daysUntilDue === 1) return 'Amanhã';
  return `Em ${daysUntilDue} dias`;
}

function badgeClass(daysUntilDue: number): string {
  if (daysUntilDue < 0) return 'bg-rose-500/10 text-rose-400 border-rose-500/20';
  if (daysUntilDue <= 1) return 'bg-amber-500/10 text-amber-400 border-amber-500/20';
  return 'bg-sky-500/10 text-sky-400 border-sky-500/20';
}

function daysInMonth(year: number, monthOneBased: number): number {
  return new Date(year, monthOneBased, 0).getDate();
}

function monthKey(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

function occurrenceKey(uid: string, taskId: string, month: string): string {
  return JSON.stringify([uid, taskId, month]);
}

function currentLocalDateKey(date = new Date()): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function dueDateForMonth(date: Date, dueDay: number): Date {
  const year = date.getFullYear();
  const month = date.getMonth() + 1;
  return new Date(year, month - 1, Math.min(dueDay, daysInMonth(year, month)));
}

function nextMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth() + 1, 1);
}

function todayAtStartOfDay(): Date {
  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function nextOneTouchOccurrence(task: RecurringTask, today = todayAtStartOfDay()): Date {
  if (task.frequency === 'anual') {
    const dueMonth = task.dueMonth ?? 1;
    const dueDate = new Date(today.getFullYear(), dueMonth - 1, Math.min(task.dueDay, daysInMonth(today.getFullYear(), dueMonth)));
    if (occurrenceRegistered(task, monthKey(dueDate))) {
      return new Date(today.getFullYear() + 1, dueMonth - 1, Math.min(task.dueDay, daysInMonth(today.getFullYear() + 1, dueMonth)));
    }
    return dueDate;
  }
  const dueDate = dueDateForMonth(today, task.dueDay);
  if (occurrenceRegistered(task, monthKey(dueDate))) {
    return dueDateForMonth(nextMonth(today), task.dueDay);
  }
  return dueDate;
}

/** Supabase: o servidor controla last_executed_month (RPC mark_recurring_executed). */
const markRecurringExecuted = (_uid: string, task: RecurringTask, transactionId: string, lastExecutedMonth: string) =>
      markRecurringExecutedSupabase(task.id, transactionId, lastExecutedMonth);

function OneTouchActionsCard({ uid, recurringTasks }: Props) {
  const { isPrivacyMode } = usePrivacy();
  const confirming = useRef(false);
  const [isConfirming, setIsConfirming] = useState(false);
  const [activeEntry, setActiveEntry] = useState<DueTask | null>(null);
  const activeTask = activeEntry?.task ?? null;
  const [activeProposal, setActiveProposal] = useState<ActionProposal | null>(null);
  const [activeQuestion, setActiveQuestion] = useState('');
  const [dismissed, setDismissed] = useState<Set<string>>(new Set());
  const [unconfirmedLinks, setUnconfirmedLinks] = useState<Set<string>>(new Set());

  // Lançamentos já criados que ainda não foram ligados à recorrente (chave → id).
  const [registered, setRegistered] = useState<Map<string, string>>(new Map());
  const [checkState, setCheckState] = useState<'checking' | 'ready' | 'failed'>('checking');
  const [checkAttempt, setCheckAttempt] = useState(0);
  const [lookupError, setLookupError] = useState(false);

  const { status, error, runAction, reset } = useAgentAction();

  useEffect(() => {
    if (!isPrivacyMode) return;
    setActiveEntry(null);
    setActiveProposal(null);
    setActiveQuestion('');
  }, [isPrivacyMode]);

  const dueTasks = useMemo<DueTask[]>(() => {
    const today = todayAtStartOfDay();
    const daysUntil = (date: Date): number => Math.round((date.getTime() - today.getTime()) / 86_400_000);

    return recurringTasks
      .flatMap((task) => {
        // Conta que espera confirmação é paga em Contas a pagar, onde dá para desfazer.
        if (!task.active || task.autoPost === false) return [];
        if ((task.startDate && localDate(today) < task.startDate) || (task.endDate && localDate(today) > task.endDate)) return [];
        const occurrence = scheduledDueDate(nextOneTouchOccurrence(task, today), task);
        if (!occurrence) return [];
        const occurrenceMonth = monthKey(occurrence);
        const daysUntilDue = daysUntil(occurrence);
        if (occurrenceRegistered(task, occurrenceMonth) || daysUntilDue > 7) return [];
        return [{ task, daysUntilDue, occurrenceMonth }];
      })
      .sort((a, b) => a.daysUntilDue - b.daysUntilDue)
      .slice(0, 5);
  }, [recurringTasks]);

  const dueKey = JSON.stringify(dueTasks.map(({ task, occurrenceMonth }) => [task.id, occurrenceMonth]));
  useEffect(() => {
    const due = JSON.parse(dueKey) as Array<[string, string]>;
    if (isPrivacyMode || due.length === 0) return;
    let current = true;
    setCheckState('checking');
    readRegisteredOccurrences(due.map(([id, month]) => occurrenceRef(id, month))).then((found) => {
      if (!current) return;
      setRegistered(new Map(due.flatMap(([id, month]) => {
        const transactionId = found.get(occurrenceRef(id, month))?.transactionId;
        return transactionId ? [[occurrenceKey(uid, id, month), transactionId] as const] : [];
      })));
      setCheckState('ready');
    }, () => { if (current) setCheckState('failed'); });
    return () => { current = false; };
  }, [uid, dueKey, isPrivacyMode, checkAttempt]);

  const visibleTasks = useMemo(
    () => dueTasks.filter(({ task }) => !dismissed.has(task.id)),
    [dueTasks, dismissed],
  );

  if (isPrivacyMode || visibleTasks.length === 0) return null;

  const handleRegister = (entry: DueTask) => {
    const { task, occurrenceMonth } = entry;
    const key = occurrenceKey(uid, task.id, occurrenceMonth);
    if (isPrivacyMode || confirming.current || checkState !== 'ready' || unconfirmedLinks.has(key) || registered.has(key)) return;
    const amountCents = task.value_cents ?? toCentavos(task.value);
    const kind = isIncome(task.type ?? '') ? 'register_income' : 'register_purchase';
    const result = buildProposal(kind, {
      description: task.description,
      amountCents,
      date: currentLocalDateKey(),
      category: task.category,
      // Despesa fixa no cartão: o lançamento cai na fatura do mesmo cartão.
      ...(kind === 'register_purchase' && task.cardId ? { cardId: task.cardId } : {}),
    });
    if (!result.ok) return;
    setLookupError(false);
    reset();
    setActiveEntry(entry);
    setActiveProposal(result.proposal);
    setActiveQuestion(buildActionQuestion(result.proposal));
  };

  /** Liga à recorrente um lançamento que já existe, sem criar outro. */
  const linkRegistered = async ({ task, occurrenceMonth }: DueTask, transactionId: string) => {
    const key = occurrenceKey(uid, task.id, occurrenceMonth);
    try {
      await markRecurringExecuted(uid, task, transactionId, occurrenceMonth);
      setDismissed((prev) => new Set(prev).add(task.id));
    } catch {
      // O lançamento já existe. Não repita seu registro para tentar confirmar o vínculo.
      setUnconfirmedLinks((prev) => new Set(prev).add(key));
    }
  };

  const handleFinish = async (entry: DueTask, transactionId: string) => {
    if (isPrivacyMode || confirming.current) return;
    confirming.current = true;
    setIsConfirming(true);
    await linkRegistered(entry, transactionId);
    confirming.current = false;
    setIsConfirming(false);
  };

  const handleConfirm = async () => {
    if (isPrivacyMode || confirming.current || !activeProposal || !activeEntry) return;
    const { task: activeTask, occurrenceMonth: lastExecutedMonth } = activeEntry;
    const key = occurrenceKey(uid, activeTask.id, lastExecutedMonth);
    if (unconfirmedLinks.has(key)) return;
    confirming.current = true;
    setIsConfirming(true);
    setLookupError(false);
    try {
      let idempotencyKey: string;
      const snapshotRef = occurrenceRef(activeTask.id, lastExecutedMonth);
      let transactionId: string | null = null;
      // Confere de novo: a confirmação pode ter sido gravada em outro aparelho.
      try {
        const record = (await readRegisteredOccurrences([snapshotRef])).get(snapshotRef);
        transactionId = record?.transactionId ?? null;
        idempotencyKey = await occurrenceKeySupabase(uid, snapshotRef, record?.attempts ?? 0);
      } catch {
        setLookupError(true);
        return;
      }
      transactionId ??= (await runAction(activeProposal, {
        intent: activeProposal.kind === 'register_income' ? 'register_income_proposal' : 'cashflow_briefing',
        question: activeQuestion,
        toolsUsed: ['recurring_task_briefing'],
        idempotencyKey,
        snapshotRef,
      })).id;
      await linkRegistered(activeEntry, transactionId);
      setActiveEntry(null);
      setActiveProposal(null);
      reset();
    } catch {
      // Falhas do registro chegam ao sheet pelo hook.
    } finally {
      confirming.current = false;
      setIsConfirming(false);
    }
  };

  const handleClose = () => {
    if (confirming.current) return;
    setActiveEntry(null);
    setActiveProposal(null);
    reset();
  };

  const activeAmountCents: Centavos | null = activeTask
    ? activeTask.value_cents ?? toCentavos(activeTask.value)
    : null;

  const rows: ActionSummaryRow[] =
    activeTask && activeAmountCents !== null
      ? [
          { label: 'Descrição', value: activeTask.description },
          { label: 'Valor', value: formatBRL(activeAmountCents), emphasis: true },
          { label: 'Categoria', value: activeTask.category },
          { label: 'Data', value: new Date().toLocaleDateString('pt-BR') },
        ]
      : [];

  return (
    <section
      aria-label="Ações de 1 Toque"
      className="rounded-xl border border-quantum-border bg-quantum-card p-4 space-y-4"
    >
      <div className="flex items-center gap-2">
        <div className="w-8 h-8 rounded-xl bg-amber-500/10 flex items-center justify-center shrink-0">
          <Zap size={17} className="text-amber-400" />
        </div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-quantum-fg">Ação de 1 Toque</h2>
          <p className="text-xs text-quantum-muted">Recorrentes a vencer — confirme em 1 toque</p>
        </div>
      </div>

      <ul className="space-y-1.5">
        {visibleTasks.map((entry) => {
          const { task, daysUntilDue, occurrenceMonth } = entry;
          const key = occurrenceKey(uid, task.id, occurrenceMonth);
          const linkUnconfirmed = unconfirmedLinks.has(key);
          const registeredId = registered.get(key);
          const amountCents = task.value_cents ?? toCentavos(task.value);
          return (
            <li
              key={task.id}
              className={`flex items-center gap-3 rounded-lg px-3 py-2 hover:bg-quantum-bg transition-colors ${linkUnconfirmed || registeredId ? 'flex-wrap' : ''}`}
            >
              <span
                className={`text-xs font-semibold px-2 py-0.5 rounded-full border shrink-0 ${badgeClass(daysUntilDue)}`}
              >
                {dueLabel(daysUntilDue)}
              </span>
              <span className="text-sm text-quantum-fg truncate flex-1 min-w-0">
                {task.description}
              </span>
              <span className="text-sm font-mono font-semibold text-quantum-fg shrink-0">
                {formatBRL(amountCents)}
              </span>
              {linkUnconfirmed ? (
                <p role="alert" className="basis-full text-xs text-quantum-fgMuted">
                  O lançamento foi criado, mas não foi possível confirmar o vínculo com a recorrência.
                  Confira em Movimentações antes de registrar de novo.
                </p>
              ) : registeredId ? (
                <div className="basis-full flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs text-quantum-fgMuted">
                    O lançamento já foi registrado. Falta só marcar a conta como paga no mês.
                  </p>
                  <button
                    onClick={() => handleFinish(entry, registeredId)}
                    disabled={isConfirming}
                    className="text-xs font-semibold px-3 py-1 rounded-lg border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 transition-colors shrink-0"
                  >
                    Concluir
                  </button>
                </div>
              ) : (
                <button
                  onClick={() => handleRegister(entry)}
                  disabled={isConfirming || checkState !== 'ready'}
                  className="text-xs font-semibold px-3 py-1 rounded-lg border border-amber-500/30 text-amber-400 hover:bg-amber-500/10 transition-colors shrink-0"
                >
                  Registrar
                </button>
              )}
            </li>
          );
        })}
      </ul>

      {checkState === 'failed' && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 text-xs text-quantum-fgMuted">
          <p>Não foi possível conferir se alguma destas contas já foi registrada.</p>
          <button
            onClick={() => setCheckAttempt((n) => n + 1)}
            className="font-semibold px-3 py-1 rounded-lg border border-quantum-border hover:bg-quantum-bg transition-colors"
          >
            Tentar de novo
          </button>
        </div>
      )}

      {activeTask !== null && (
        <ActionConfirmationSheet
          open
          onClose={handleClose}
          onConfirm={handleConfirm}
          title="Registrar recorrente"
          question={activeQuestion}
          rows={rows}
          status={isConfirming ? 'running' : lookupError ? 'error' : status}
          error={lookupError
            ? { code: 'unavailable', message: 'Não foi possível conferir se esta conta já foi registrada. Nada foi lançado agora. Tente de novo.' }
            : error}
        />
      )}
    </section>
  );
}

export default OneTouchActionsCard;
