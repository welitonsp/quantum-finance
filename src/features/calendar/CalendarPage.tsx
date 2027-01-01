import { nextPendingRecurringDueDate, occurrenceRegistered, scheduledDueDate } from '../simulation/recurringDueDate';
import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useState, useMemo } from 'react';
import { ChevronLeft, ChevronRight, CalendarDays, Repeat, CreditCard, Target, Banknote, Landmark } from 'lucide-react';
import { useRecurring } from '../../hooks/useRecurring';
import { useCreditCards } from '../../hooks/useCreditCards';
import { useGoals } from '../../hooks/useGoals';
import { useDebts } from '../../hooks/useDebts';
import { usePayrollReference } from '../remuneracao/usePayrollReference';
import { hasPayrollPref, readPayrollPref } from '../remuneracao/payrollPayDay';
import { hasSalaryRecurring, payrollLoanEnds, payrollPaymentIn } from '../remuneracao/payrollReference';
import { MoneyDisplay } from '../../shared/components/ui';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { invoiceDueInMonth } from '../../lib/cardProjection';
import type { LucideIcon } from 'lucide-react';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { parseTxDate, todayLocalISO } from '../../shared/lib/txDate';

interface Props {
  uid: string;
  /** Histórico de lançamentos: diz qual fatura já foi paga. */
  transactions?: Transaction[];
}

const NO_TRANSACTIONS: Transaction[] = [];

type EventKind = 'expense' | 'income' | 'bill-due' | 'bill-closing' | 'goal' | 'payroll' | 'loan-end';

interface CalEvent {
  id:          string;
  kind:        EventKind;
  label:       string;
  amountCents: Centavos;
}

type DayEvents = Map<number, CalEvent[]>;

const KIND_CFG: Record<EventKind, {
  dot:   string;
  badge: string;
  text:  string;
  icon:  LucideIcon;
  name:  string;
}> = {
  expense:      { dot: 'bg-red-400',     badge: 'bg-red-500/10 border-red-500/25 text-red-400',          text: 'text-red-400',     icon: Repeat,     name: 'Despesa Fixa'    },
  income:       { dot: 'bg-emerald-400', badge: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400', text: 'text-emerald-400', icon: Repeat,     name: 'Receita Fixa'    },
  'bill-due':   { dot: 'bg-blue-400',    badge: 'bg-blue-500/10 border-blue-500/25 text-blue-400',        text: 'text-blue-400',    icon: CreditCard, name: 'Venc. Fatura'    },
  'bill-closing': { dot: 'bg-amber-400', badge: 'bg-amber-500/10 border-amber-500/25 text-amber-400',     text: 'text-amber-400',   icon: CreditCard, name: 'Fechamento'      },
  goal:         { dot: 'bg-quantum-accent',  badge: 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted',  text: 'text-quantum-fgMuted',  icon: Target,     name: 'Prazo de Meta'   },
  payroll:      { dot: 'bg-emerald-400', badge: 'bg-emerald-500/10 border-emerald-500/25 text-emerald-400', text: 'text-emerald-400', icon: Banknote,   name: 'Salário previsto' },
  'loan-end':   { dot: 'bg-quantum-accent', badge: 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted', text: 'text-quantum-fgMuted', icon: Landmark, name: 'Fim de consignado' },
};

const MESES = [
  'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
  'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro',
] as const;

const DIAS_SEMANA = ['Dom','Seg','Ter','Qua','Qui','Sex','Sáb'] as const;

/** Dia 31 em mês curto cai no último dia. */
function dayInMonth(year: number, month: number, day: number): Date {
  return new Date(year, month, Math.min(day, new Date(year, month + 1, 0).getDate()));
}

export default function CalendarPage({ uid, transactions = NO_TRANSACTIONS }: Props) {
  const today = new Date();
  // null = a pessoa ainda não navegou: a tela segue o próximo vencimento.
  const [picked, setPicked] = useState<{ year: number; month: number; day: number | null } | null>(null);

  const { recurringTasks } = useRecurring(uid);
  const { cards }          = useCreditCards(uid);
  const { goals }          = useGoals(uid);
  const { debts }          = useDebts(uid);
  // A folha só informa a data; com o salário nas receitas fixas, vale a receita.
  const payroll            = usePayrollReference(uid, hasPayrollPref() && !hasSalaryRecurring(recurringTasks));

  const todayKey = todayLocalISO(today);
  const nextDue = useMemo(() => {
    const start = parseTxDate(todayKey);
    start.setHours(0, 0, 0, 0);
    const dues: { date: Date; label: string }[] = [];
    for (const task of recurringTasks) {
      if (!task.active || task.type === 'entrada' || task.type === 'receita') continue;
      const date = nextPendingRecurringDueDate(start, task);
      if (date) dues.push({ date, label: task.description });
    }
    for (const card of cards) {
      if (!card.active) continue;
      // Fatura já paga não é mais um vencimento: vale a do mês seguinte.
      for (let step = 0; step < 4; step++) {
        const date = dayInMonth(start.getFullYear(), start.getMonth() + step, card.dueDay);
        if (date < start) continue;
        if (invoiceDueInMonth(card, todayLocalISO(date).slice(0, 7), transactions, todayKey).paid) continue;
        dues.push({ date, label: `Fatura ${card.name}` });
        break;
      }
    }
    return dues.sort((a, b) => a.date.getTime() - b.date.getTime())[0] ?? null;
  }, [recurringTasks, cards, transactions, todayKey]);

  const focus = nextDue?.date ?? today;
  const { year, month, day: selectedDay } = picked
    ?? { year: focus.getFullYear(), month: focus.getMonth(), day: focus.getDate() };
  const showingNextDue = nextDue !== null && year === nextDue.date.getFullYear()
    && month === nextDue.date.getMonth() && selectedDay === nextDue.date.getDate();

  const daysInMonth    = new Date(year, month + 1, 0).getDate();
  const firstDayOfWeek = new Date(year, month, 1).getDay();
  const totalCells     = Math.ceil((firstDayOfWeek + daysInMonth) / 7) * 7;

  const dayEvents = useMemo<DayEvents>(() => {
    const map = new Map<number, CalEvent[]>();
    const monthKey = `${year}-${String(month + 1).padStart(2, '0')}`;

    const push = (day: number, evt: CalEvent) => {
      if (day < 1 || day > daysInMonth) return;
      const list = map.get(day) ?? [];
      list.push(evt);
      map.set(day, list);
    };

    for (const task of recurringTasks) {
      if (!task.active) continue;
      const isAnnual = task.frequency === 'anual';
      const inMonth  = !isAnnual || (task.dueMonth ?? 0) === month + 1;
      if (!inMonth) continue;
      const due = scheduledDueDate(new Date(year, month, 1), task);
      if (!due) continue;
      push(due.getDate(), {
        id:          `rec-${task.id}`,
        kind:        (task.type === 'entrada' || task.type === 'receita') ? 'income' : 'expense',
        label:       occurrenceRegistered(task, monthKey) ? `${task.description} (já registrada)` : task.description,
        amountCents: task.value_cents ?? (0 as Centavos),
      });
    }

    for (const card of cards) {
      if (!card.active) continue;
      push(Math.min(card.dueDay, daysInMonth), {
        id:          `bill-${card.id}`,
        kind:        'bill-due',
        label:       `Fatura ${card.name}${invoiceDueInMonth(card, monthKey, transactions, todayKey).paid ? ' (paga)' : ''}`,
        amountCents: 0 as Centavos,
      });
      push(Math.min(card.closingDay, daysInMonth), {
        id:          `close-${card.id}`,
        kind:        'bill-closing',
        label:       `Fechamento ${card.name}`,
        amountCents: 0 as Centavos,
      });
    }

    for (const goal of goals) {
      if (!goal.deadline) continue;
      const parts = goal.deadline.split('-').map(Number);
      const [gy, gm, gd] = parts as [number, number, number];
      if (gy === year && gm === month + 1) {
        push(gd, {
          id:          `goal-${goal.id}`,
          kind:        'goal',
          label:       goal.name,
          amountCents: goal.targetCents,
        });
      }
    }

    if (payroll.status === 'ready') {
      for (const source of payroll.payrolls) {
        const payment = payrollPaymentIn(monthKey, source, readPayrollPref(uid, source.label).day);
        if (payment) push(Number(payment.date.slice(8)), {
          id: `payroll-${source.source}`,
          kind: 'payroll',
          label: `Salário previsto · ${source.label} (${payment.estimated ? 'referência' : 'folha'} ${source.reference.split('-').reverse().join('/')})`,
          amountCents: source.net,
        });
      }
    }
    for (const loan of payrollLoanEnds(debts)) {
      if (loan.endMonth !== monthKey) continue;
      const day = debts.find(debt => debt.id === loan.debtId)?.dueDayOfMonth ?? 1;
      push(Math.min(Math.max(day, 1), daysInMonth), {
        id: `loan-${loan.debtId}`, kind: 'loan-end', label: `Última parcela prevista · ${loan.name}`, amountCents: 0 as Centavos,
      });
    }

    return map;
  }, [uid, year, month, daysInMonth, recurringTasks, cards, goals, debts, payroll, transactions, todayKey]);

  const goToMonth = (step: number) => {
    const target = new Date(year, month + step, 1);
    setPicked({ year: target.getFullYear(), month: target.getMonth(), day: null });
  };

  const isToday = (day: number) =>
    day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  const selectedEvents = selectedDay !== null ? (dayEvents.get(selectedDay) ?? []) : [];

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarDays}
        title="Calendário Financeiro"
        subtitle="Vencimentos, fechamentos de cartão e prazos de metas"
      />

      {nextDue && (
        <div className={`${moduleCard} flex flex-wrap items-center justify-between gap-2 p-4`}>
          <p className="min-w-0 break-words text-sm text-quantum-fgMuted">
            Próximo vencimento: <strong className="font-semibold text-quantum-fg">{nextDue.label}, {nextDue.date.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}</strong>
          </p>
          {!showingNextDue && (
            <button type="button" onClick={() => setPicked(null)} className="min-h-11 text-sm font-semibold text-quantum-accent">Ir para o dia</button>
          )}
        </div>
      )}

      {/* Navegação */}
      <div className="flex items-center justify-between">
        <button
          onClick={() => goToMonth(-1)}
          aria-label="Mês anterior"
          className="grid h-11 w-11 place-items-center rounded-xl bg-quantum-card border border-quantum-border hover:border-quantum-accent/40 text-quantum-fgMuted hover:text-quantum-fg transition-colors"
        >
          <ChevronLeft className="w-5 h-5" />
        </button>
        <h2 className="text-lg font-semibold text-quantum-fg">{MESES[month]} {year}</h2>
        <button
          onClick={() => goToMonth(1)}
          aria-label="Próximo mês"
          className="grid h-11 w-11 place-items-center rounded-xl bg-quantum-card border border-quantum-border hover:border-quantum-accent/40 text-quantum-fgMuted hover:text-quantum-fg transition-colors"
        >
          <ChevronRight className="w-5 h-5" />
        </button>
      </div>

      {/* Legenda */}
      <div className="flex flex-wrap gap-4">
        {(Object.entries(KIND_CFG) as [EventKind, (typeof KIND_CFG)[EventKind]][]).map(([kind, cfg]) => (
          <div key={kind} className="flex items-center gap-1.5">
            <div className={`w-2.5 h-2.5 rounded-full ${cfg.dot}`} />
            <span className="text-xs text-quantum-fgMuted font-medium">{cfg.name}</span>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[1fr_280px] gap-6">
        {/* Grade do calendário */}
        <div className={`${moduleCard} overflow-hidden`}>
          {/* Cabeçalho dos dias da semana */}
          <div className="grid grid-cols-7 border-b border-quantum-border">
            {DIAS_SEMANA.map(d => (
              <div key={d} className="py-2.5 text-center text-xs font-semibold text-quantum-fgMuted">
                {d}
              </div>
            ))}
          </div>

          {/* Células dos dias */}
          <div className="grid grid-cols-7">
            {Array.from({ length: totalCells }, (_, i) => {
              const day      = i - firstDayOfWeek + 1;
              const isValid  = day >= 1 && day <= daysInMonth;
              const events   = isValid ? (dayEvents.get(day) ?? []) : [];
              const isSelected = isValid && selectedDay === day;
              const todayDay = isValid && isToday(day);

              return (
                <button
                  key={i}
                  onClick={() => isValid && setPicked({ year, month, day: selectedDay === day ? null : day })}
                  disabled={!isValid}
                  aria-hidden={!isValid || undefined}
                  aria-pressed={isValid ? isSelected : undefined}
                  aria-current={todayDay ? 'date' : undefined}
                  aria-label={isValid ? `${day} de ${MESES[month]!.toLowerCase()} de ${year}, ${events.length === 0
                    ? 'nenhum evento' : `${events.length} evento${events.length === 1 ? '' : 's'}`}` : undefined}
                  className={[
                    'relative min-h-[72px] p-1.5 border-b border-r border-quantum-border/30 flex flex-col items-start transition-colors',
                    !isValid    ? 'cursor-default' : 'cursor-pointer hover:bg-quantum-bgSecondary/50',
                    isSelected  ? 'bg-quantum-accent/5 border-l-2 border-l-quantum-accent' : '',
                  ].join(' ')}
                >
                  {isValid && (
                    <>
                      <span className={`text-xs font-semibold w-6 h-6 flex items-center justify-center rounded-full mb-1 ${
                        todayDay
                          ? 'bg-quantum-accent text-quantum-bg'
                          : isSelected
                            ? 'text-quantum-accent'
                            : 'text-quantum-fgMuted'
                      }`}>
                        {day}
                      </span>
                      <div className="flex flex-wrap gap-0.5">
                        {events.slice(0, 3).map(evt => (
                          <div key={evt.id} className={`w-1.5 h-1.5 rounded-full ${KIND_CFG[evt.kind].dot}`} />
                        ))}
                        {events.length > 3 && (
                          <span className="text-xs text-quantum-fgMuted font-semibold">+{events.length - 3}</span>
                        )}
                      </div>
                    </>
                  )}
                </button>
              );
            })}
          </div>
        </div>

        {/* Painel do dia selecionado */}
        <div className={`${moduleCard} p-4`}>
          {selectedDay !== null ? (
            <div>
              <div className="flex items-center gap-2 mb-4">
                <div className={`w-8 h-8 rounded-xl flex items-center justify-center text-sm font-semibold ${
                  isToday(selectedDay)
                    ? 'bg-quantum-accent text-quantum-bg'
                    : 'bg-quantum-bgSecondary text-quantum-fg'
                }`}>
                  {selectedDay}
                </div>
                <div>
                  <p className="text-sm font-semibold text-quantum-fg">
                    {String(selectedDay).padStart(2, '0')}/{String(month + 1).padStart(2, '0')}/{year}
                  </p>
                  <p className="text-xs text-quantum-fgMuted">
                    {selectedEvents.length} evento{selectedEvents.length !== 1 ? 's' : ''}
                  </p>
                </div>
              </div>

              {selectedEvents.length === 0 ? (
                <p className="text-xs text-quantum-fgMuted text-center py-6">Nenhum evento neste dia.</p>
              ) : (
                <div className="space-y-2">
                  {selectedEvents.map(evt => {
                    const cfg  = KIND_CFG[evt.kind];
                    const Icon = cfg.icon;
                    return (
                      <div key={evt.id} className={`flex items-center gap-3 p-3 rounded-xl border ${cfg.badge}`}>
                        <Icon className="w-4 h-4 shrink-0" />
                        <div className="min-w-0 flex-1">
                          <p className="text-xs font-semibold truncate">{evt.label}</p>
                          {evt.amountCents > 0 && (
                            <MoneyDisplay
                              cents={evt.amountCents}
                              size="sm"
                              className={`mt-0.5 ${cfg.text}`}
                            />
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-10 text-center">
              <CalendarDays className="w-10 h-10 text-quantum-fgMuted/40 mb-3" />
              <p className="text-xs text-quantum-fgMuted">Clique em um dia para ver os eventos</p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
