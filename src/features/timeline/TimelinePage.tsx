import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useState, useMemo } from 'react';
import {
  CalendarRange, TrendingUp, TrendingDown, Clock, Repeat, CreditCard,
  ChevronDown, ChevronUp, ArrowDown, ArrowUp,
} from 'lucide-react';
import { useTransactions } from '../../hooks/useTransactions';
import { useCreditCards } from '../../hooks/useCreditCards';
import { markInvoicesWithoutDetail } from '../../lib/invoiceDetail';
import { useRecurring } from '../../hooks/useRecurring';
import TimelineWidget from '../../components/TimelineWidget';
import { LoadingPage, EmptyState, Badge } from '../../shared/components/ui';
import { computeCashflowTimeline } from '../../lib/cashflowTimeline';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { DailyBalance, TimelineEvent } from '../../lib/cashflowTimeline';

interface Props {
  uid: string;
  currentBalanceCents: Centavos;
  /**
   * Saldo de caixa confirmado (compras no cartão ainda não saíram dele). Só aí
   * as compras no cartão entram na data do pagamento da fatura.
   */
  cashBasis?: boolean;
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

function todayISO(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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
  // A média diária existe em todo dia futuro: só conta quando é o que está na tela.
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
              {dated > 0 ? `${dated} evento${dated > 1 ? 's' : ''}` : 'Média do dia'}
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

export default function TimelinePage({ uid, currentBalanceCents, cashBasis = false }: Props) {
  const { transactions: rawTransactions, loading: loadingTx } = useTransactions(uid);
  const { cards, readyForEstimates } = useCreditCards(uid, rawTransactions);
  // Sem caixa confirmado o saldo pode já descontar compras no cartão: mantém a
  // projeção antiga para não tirar a mesma compra duas vezes.
  const timelineCards = useMemo(
    () => (cashBasis && readyForEstimates !== false ? cards : undefined),
    [cashBasis, readyForEstimates, cards],
  );
  const transactions = useMemo(() => markInvoicesWithoutDetail(rawTransactions, cards), [rawTransactions, cards]);
  const { recurringTasks, loading: loadingRec } = useRecurring(uid);
  const [eventFilter, setEventFilter] = useState<EventFilter>('todos');
  const [showPast, setShowPast] = useState(false);
  const [showAll, setShowAll] = useState(false);

  const today = todayISO();

  const timeline = useMemo(() =>
    computeCashflowTimeline({
      currentBalanceCents,
      transactions,
      recurringTasks,
      today,
      daysAhead: 90,
      incomeScenario: 'median',
      ...(timelineCards ? { cards: timelineCards } : {}),
    }),
    [currentBalanceCents, transactions, recurringTasks, today, timelineCards],
  );

  const filteredTimeline = useMemo((): DailyBalance[] => {
    const base = showPast ? timeline : timeline.filter(d => d.date >= today);
    // Todo dia futuro tem uma projeção diária igual. Na lista geral ficam só os dias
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

  if (loadingTx || loadingRec) return <LoadingPage label="Carregando timeline..." />;

  return (
    <div className="quantum-page-workspace max-w-5xl mx-auto space-y-6">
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
              {lbl}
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
