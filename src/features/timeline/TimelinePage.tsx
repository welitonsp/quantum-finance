import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useState, useMemo } from 'react';
import {
  CalendarRange, TrendingUp, TrendingDown, Clock, Repeat, CreditCard,
  ChevronDown, ChevronUp, ArrowDown, ArrowUp,
} from 'lucide-react';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';
import type { TimelineCard } from '../../lib/cashflowTimeline';
import TimelineWidget from '../../components/TimelineWidget';
import { LoadingPage, EmptyState, Badge } from '../../shared/components/ui';
import { computeCashflowTimeline, usesWeeklyCash } from '../../lib/cashflowTimeline';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { DailyBalance, TimelineEvent } from '../../lib/cashflowTimeline';

interface Props {
  debtEvents?: Parameters<typeof computeCashflowTimeline>[0]['debtEvents'];
  transactions: Transaction[];
  recurringTasks: RecurringTask[];
  currentBalanceCents: Centavos;
  today: string;
  cards?: readonly TimelineCard[] | undefined;
  status: 'ready' | 'loading' | 'partial' | 'unavailable';
}

/** Dias com evento mostrados de início; o resto abre sob demanda. */
const FIRST_DAYS = 14;

type EventFilter = 'todos' | 'recorrentes' | 'faturas' | 'parcelas' | 'projecao';

const FILTER_LABELS: Record<EventFilter, string> = {
  todos:       'Todos',
  recorrentes: 'Contas cadastradas',
  faturas:     'Faturas do cartão',
  parcelas:    'Parcelas',
  projecao:    'Média diária',
};

const FILTER_TYPE: Record<Exclude<EventFilter, 'todos'>, TimelineEvent['type']> = {
  recorrentes: 'recurring',
  faturas:     'invoice',
  parcelas:    'installment',
  projecao:    'projection',
};

const EVENT_BADGE: Record<TimelineEvent['type'], { label: string; variant: 'warning' | 'default' | 'info' | 'muted' }> = {
  recurring:   { label: 'Fixo', variant: 'warning' },
  invoice:     { label: 'Fatura', variant: 'default' },
  installment: { label: 'Parcela', variant: 'info' },
  projection:  { label: 'Projeção', variant: 'muted' },
};

function formatDisplayDate(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
  const dt = new Date(`${isoDate}T12:00:00`);
  return `${weekdays[dt.getDay()]} ${String(d).padStart(2, '0')}/${String(m).padStart(2, '0')}`;
}

function EventRow({ event }: { event: TimelineEvent }) {
  const isIn = event.direction === 'in';
  return (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <div className="flex items-center gap-2 min-w-0">
        <div className={`p-1 rounded-md ${isIn ? 'bg-emerald-500/10 text-emerald-400' : 'bg-red-500/10 text-red-400'}`}>
          {isIn ? <ArrowUp className="w-3 h-3" /> : <ArrowDown className="w-3 h-3" />}
        </div>
        <span className="text-xs text-quantum-fg truncate">{event.description}</span>
        <Badge label={EVENT_BADGE[event.type].label} variant={EVENT_BADGE[event.type].variant} />
      </div>
      <span className={`text-xs font-semibold font-mono shrink-0 ${isIn ? 'text-emerald-400' : 'text-red-400'}`}>
        {isIn ? '+' : '-'}{formatBRL(event.amountCents)}
      </span>
    </div>
  );
}

function DayRow({ day, isToday }: { day: DailyBalance; isToday: boolean }) {
  const [open, setOpen] = useState(isToday);
  const hasEvents = day.events.length > 0;
  // A projeção não conta como um compromisso datado.
  const dated = day.events.filter(ev => ev.type !== 'projection').length;
  const isNeg = day.balanceCents < 0;

  return (
    <div className={`rounded-xl border transition-colors ${
      isToday
        ? 'border-quantum-accent/40 bg-quantum-accent/5'
        : hasEvents
        ? 'border-quantum-border bg-quantum-card hover:border-quantum-border/70'
        : 'border-quantum-border/30 bg-transparent opacity-50'
    }`}>
      <button
        className="w-full flex items-center justify-between gap-3 px-4 py-3"
        onClick={() => hasEvents && setOpen(o => !o)}
        aria-expanded={open}
        disabled={!hasEvents}
      >
        <div className="flex items-center gap-3">
          {isToday && (
            <span className="text-xs font-semibold text-quantum-accent bg-quantum-accent/15 border border-quantum-accent/30 px-2 py-0.5 rounded-full">
              Hoje
            </span>
          )}
          <span className="text-xs font-semibold text-quantum-fgMuted">{formatDisplayDate(day.date)}</span>
          {hasEvents && (
            <span className="text-xs text-quantum-fgMuted">
              {dated > 0 ? `${dated} evento${dated > 1 ? 's' : ''}` : day.events.some(e => e.weekly) ? 'Projeção do dia' : 'Média do dia'}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className={`text-sm font-semibold font-mono ${isNeg ? 'text-red-400' : 'text-quantum-fg'}`}>
            {formatBRL(day.balanceCents)}
          </span>
          {hasEvents && (
            open ? <ChevronUp className="w-4 h-4 text-quantum-fgMuted" /> : <ChevronDown className="w-4 h-4 text-quantum-fgMuted" />
          )}
        </div>
      </button>

      {open && hasEvents && (
        <div className="px-4 pb-3 border-t border-quantum-border/30 pt-2 space-y-0.5">
          {day.events.map((ev, i) => <EventRow key={i} event={ev} />)}
        </div>
      )}
    </div>
  );
}

export default function TimelinePage({ transactions, recurringTasks, currentBalanceCents, today, cards:timelineCards, debtEvents, status }: Props) {
  const [eventFilter, setEventFilter] = useState<EventFilter>('todos');
  const [showPast, setShowPast] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const timeline = useMemo(() =>
    status !== 'ready' ? [] : computeCashflowTimeline({
      historyComplete: true, debtEvents,
      currentBalanceCents,
      transactions,
      recurringTasks,
      today,
      daysAhead: 90,
      incomeScenario: 'median',
      ...(timelineCards ? { cards: timelineCards } : {}),
    }),
    [currentBalanceCents, transactions, recurringTasks, today, timelineCards, debtEvents, status],
  );

  const filteredTimeline = useMemo((): DailyBalance[] => {
    const base = showPast ? timeline : timeline.filter(d => d.date >= today);
    // Na lista geral ficam só os dias
    // com conta ou parcela; a projeção dia a dia continua no gráfico e no filtro dela.
    if (eventFilter === 'todos') {
      return base.filter(d => d.date <= today || d.events.some(ev => ev.type !== 'projection'));
    }
    return base.map(d => ({
      ...d,
      events: d.events.filter(ev => ev.type === FILTER_TYPE[eventFilter]),
    })).filter(d => d.events.length > 0);
  }, [timeline, showPast, eventFilter, today]);

  const visibleDays = showAll ? filteredTimeline : filteredTimeline.slice(0, FIRST_DAYS);
  const hiddenDays = filteredTimeline.length - visibleDays.length;

  // Entradas e saídas somam tudo o que move o saldo projetado, inclusive a média
  // diária: saldo atual + entradas − saídas = saldo em 90 dias.
  const totalOutCents = useMemo(() =>
    timeline
      .filter(d => d.date >= today)
      .flatMap(d => d.events)
      .filter(ev => ev.direction === 'out')
      .reduce((acc, ev) => acc + ev.amountCents, 0) as Centavos,
    [timeline, today],
  );

  const totalInCents = useMemo(() =>
    timeline
      .filter(d => d.date >= today)
      .flatMap(d => d.events)
      .filter(ev => ev.direction === 'in')
      .reduce((acc, ev) => acc + ev.amountCents, 0) as Centavos,
    [timeline, today],
  );

  const upcomingCount = timeline
    .filter(d => d.date >= today)
    .reduce((acc, d) => acc + d.events.filter(ev => ev.type !== 'projection').length, 0);

  if (status === 'loading') return <LoadingPage label="Carregando timeline..." />;

  if (status !== 'ready') return <p role="status" className="text-sm text-quantum-fgMuted">
    {status === 'partial' ? 'Previsão pausada até completar o histórico de movimentações.'
      : 'Previsão pausada. Confira o saldo, as contas cadastradas e as faturas. Confira também as parcelas em Contas a pagar.'}
  </p>;
  const weekly = usesWeeklyCash(timeline);

  return (
    <div className="space-y-6">
      <PageHeader
        icon={CalendarRange}
        title="Timeline Financeira"
        subtitle="Passado registrado e futuro projetado em 90 dias"
      />
      {timelineCards && timelineCards.length > 0 && (
        <p className="text-xs text-quantum-fgMuted -mt-3">
          Compras no cartão saem do saldo no dia do vencimento da fatura, quando o pagamento sai da conta.
        </p>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Saldo atual', value: currentBalanceCents, icon: CreditCard, color: currentBalanceCents >= 0 ? 'text-quantum-fg' : 'text-red-400' },
          { label: 'Saídas previstas', value: totalOutCents, icon: TrendingDown, color: 'text-red-400' },
          { label: 'Entradas previstas', value: totalInCents, icon: TrendingUp, color: 'text-emerald-400' },
          { label: 'Eventos futuros', value: null, icon: Repeat, color: 'text-quantum-accent', text: `${upcomingCount} ${upcomingCount === 1 ? 'item' : 'itens'}` },
        ].map(({ label, value, icon: Icon, color, text }) => (
          <div key={label} className="bg-quantum-card border border-quantum-border rounded-xl p-4">
            <div className="flex items-center gap-2 mb-2">
              <Icon className={`w-4 h-4 ${color}`} />
              <span className="text-xs text-quantum-fgMuted">{label}</span>
            </div>
            <p className={`text-lg font-semibold font-mono ${color}`}>
              {text ?? formatBRL(value!)}
            </p>
          </div>
        ))}
      </div>

      {/* Gráfico */}
      <TimelineWidget
        today={today}
        baseTimeline={timeline}
        debtEvents={debtEvents}
        transactions={transactions}
        recurringTasks={recurringTasks}
        currentBalanceCents={currentBalanceCents}
        {...(timelineCards ? { cards: timelineCards } : {})}
      />

      {/* Filtros da lista */}
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex min-w-0 max-w-full flex-wrap items-center gap-1 bg-quantum-card border border-quantum-border rounded-xl p-1">
          {(Object.entries(FILTER_LABELS) as [EventFilter, string][]).map(([key, lbl]) => (
            <button
              key={key}
              onClick={() => setEventFilter(key)}
              className={`min-h-11 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
                eventFilter === key
                  ? 'bg-quantum-accent/20 text-quantum-accent border border-quantum-accent/30'
                  : 'text-quantum-fgMuted hover:text-quantum-fg'
              }`}
            >
              {key === 'projecao' && weekly ? 'Projeção diária' : lbl}
            </button>
          ))}
        </div>

        <button
          onClick={() => setShowPast(p => !p)}
          className={`flex min-h-11 items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold border transition-colors ${
            showPast
              ? 'bg-quantum-bgSecondary text-quantum-fgMuted border-quantum-border'
              : 'bg-quantum-card text-quantum-fgMuted border-quantum-border hover:text-quantum-fg'
          }`}
        >
          <Clock className="w-3.5 h-3.5" />
          {showPast ? 'Ocultar passado' : 'Mostrar passado'}
        </button>
      </div>

      {/* Lista de dias */}
      {filteredTimeline.length === 0 ? (
        <EmptyState
          icon={CalendarRange}
          title="Nenhum evento encontrado"
          description="Tente remover os filtros ou cadastrar contas em Contas a pagar."
        />
      ) : (
        <div className="space-y-2">
          {visibleDays.map(day => (
            <DayRow
              key={day.date}
              day={day}
              isToday={day.date === today}
            />
          ))}
          {hiddenDays > 0 && (
            <button type="button" onClick={() => setShowAll(true)} className="btn-quantum-secondary w-full">
              Mostrar mais {hiddenDays} {hiddenDays === 1 ? 'dia' : 'dias'}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
