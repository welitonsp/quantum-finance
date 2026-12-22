import { useMemo, useState } from 'react';
import {
  AlertTriangle, CreditCard, Repeat, CheckCircle2, Zap,
} from 'lucide-react';
import { useNavigation } from '../contexts/NavigationContext';
import { formatBRL, toCentavos } from '../shared/types/money';
import { formatCurrency, formatPercent } from '../utils/formatters';
import type { RecurringTask, CreditCardWithMetrics } from '../shared/types/transaction';
import { nextCardMonthlyDate } from '../lib/cardCalendar';
import { nextPendingRecurringDueDate } from '../features/simulation/recurringDueDate';
import type { DashboardBudgetAlert } from '../utils/dashboardUtils';

type SourceStatus = 'loading' | 'unavailable' | 'ready';

interface Props {
  budgetAlerts: DashboardBudgetAlert[];
  budgetCoverageNotice?: string | null;
  recurringTasks: RecurringTask[];
  recurringStatus: SourceStatus;
  cards: CreditCardWithMetrics[];
  invoiceHistoryReady: boolean;
  cardsWithUnconfirmedPayment: ReadonlySet<string>;
  cardsStatus: SourceStatus;
  loading?: boolean;
  /**
   * Outro card da Hoje já mostra um aviso (gasto comprometido, déficit ou
   * saúde em atenção). Sem itens aqui, o painel não diz "tudo sob controle"
   * ao lado desse aviso (QF-07).
   */
  otherWarning?: string | null;
}

interface ActionItem {
  id: string;
  tipo: 'fatura' | 'recorrente' | 'orcamento';
  titulo: string;
  descricao: string;
  urgencia: 'critica' | 'alta' | 'media';
  navTarget?: string;
  /** Presentes apenas em itens de orçamento (tipo 'orcamento') para a barra de progresso. */
  percentUsed?: number;
  spentCents?: number;
  limitCents?: number;
}

function diasParaRecorrente(task: RecurringTask): number | null {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const next = nextPendingRecurringDueDate(today, task);
  return next ? Math.round((next.getTime() - today.getTime()) / 86_400_000) : null;
}

/** Os mais urgentes vêm primeiro; o resto abre em "Ver mais". */
const FIRST_ALERTS = 3;

export default function CentroComandoWidget({
  budgetAlerts, budgetCoverageNotice, recurringTasks, recurringStatus, cards, cardsStatus, invoiceHistoryReady, cardsWithUnconfirmedPayment, loading = false, otherWarning = null,
}: Props) {
  const { setCurrentPage } = useNavigation();
  const [showAll, setShowAll] = useState(false);
  const coverageNotice = [
    budgetCoverageNotice,
    recurringStatus === 'loading' ? 'Carregando recorrências para os alertas.'
      : recurringStatus === 'unavailable' ? 'Não foi possível confirmar as recorrências.' : null,
    cardsStatus === 'loading' ? 'Carregando cartões para os alertas.'
      : cardsStatus === 'unavailable' ? 'Não foi possível confirmar os cartões.'
        : !invoiceHistoryReady && cards.some(card => card.active)
          ? 'Alertas de fatura pausados até confirmar o histórico.'
          : cards.some(card => card.active && cardsWithUnconfirmedPayment.has(card.id))
            ? 'Alguns alertas de fatura estão pausados: há pagamentos agendados ou com data inválida.'
            : null,
  ].filter(Boolean).join(' ');

  const actionItems = useMemo<ActionItem[]>(() => {
    const items: ActionItem[] = [];

    // 1. Orçamentos — críticos (>100%, urgência crítica) e em atenção (≥80%, urgência média)
    for (const alert of budgetAlerts) {
      if (alert.status === 'critical') {
        items.push({
          id:          `budget-${alert.id}`,
          tipo:        'orcamento',
          titulo:      `Orçamento estourado: ${alert.category}`,
          descricao:   `${formatPercent(alert.percentUsed, 0)} do limite atingido em ${alert.month}`,
          urgencia:    'critica',
          navTarget:   'reports',
          percentUsed: alert.percentUsed,
          spentCents:  alert.spentCents,
          limitCents:  alert.limitCents,
        });
      } else if (alert.status === 'attention') {
        items.push({
          id:          `budget-${alert.id}`,
          tipo:        'orcamento',
          titulo:      `Orçamento em atenção: ${alert.category}`,
          descricao:   `${formatPercent(alert.percentUsed, 0)} do limite usado em ${alert.month}`,
          urgencia:    'media',
          navTarget:   'reports',
          percentUsed: alert.percentUsed,
          spentCents:  alert.spentCents,
          limitCents:  alert.limitCents,
        });
      }
    }

    // 2. Faturas de cartão fechando em ≤7 dias
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    for (const card of cardsStatus === 'ready' && invoiceHistoryReady ? cards : []) {
      if (!card.active || cardsWithUnconfirmedPayment.has(card.id) || !(card.metrics.faturaCents > 0)) continue;
      const closingDate = nextCardMonthlyDate(today, card.closingDay);
      const dias = Math.round((closingDate.getTime() - today.getTime()) / 86_400_000);
      if (dias <= 7) {
        items.push({
          id:        `card-${card.id}`,
          tipo:      'fatura',
          titulo:    `Fatura fecha ${dias === 0 ? 'hoje' : `em ${dias}d`}: ${card.name}`,
          descricao: `Fechamento: ${String(closingDate.getDate()).padStart(2, '0')}/${String(closingDate.getMonth() + 1).padStart(2, '0')}`,
          urgencia:  dias <= 2 ? 'critica' : dias <= 4 ? 'alta' : 'media',
          navTarget: 'cards',
        });
      }
    }

    // 3. Recorrentes vencendo em ≤5 dias (receita fixa não é chamada de despesa)
    const ativas = recurringStatus === 'ready' ? recurringTasks.filter(t => t.active) : [];
    for (const task of ativas) {
      const dias = diasParaRecorrente(task);
      if (dias !== null && dias <= 5) {
        items.push({
          id:        `rec-${task.id}`,
          tipo:      'recorrente',
          titulo:    `${task.type === 'entrada' ? 'Receita fixa' : 'Despesa fixa'} em ${dias === 0 ? 'hoje' : `${dias}d`}: ${task.description}`,
          descricao: task.value_cents !== undefined
            ? formatBRL(task.value_cents)
            : task.value !== null && task.value !== undefined ? formatBRL(toCentavos(task.value)) : task.description,
          urgencia:  dias === 0 ? 'critica' : dias <= 2 ? 'alta' : 'media',
          navTarget: 'recurring',
        });
      }
    }

    // Ordena: crítica > alta > media
    const order = { critica: 0, alta: 1, media: 2 };
    return items.sort((a, b) => order[a.urgencia] - order[b.urgencia]);
  }, [budgetAlerts, recurringTasks, recurringStatus, cards, cardsStatus, invoiceHistoryReady, cardsWithUnconfirmedPayment]);

  if (loading) {
    return (
      <section
        className="rounded-xl border border-quantum-border bg-quantum-card overflow-hidden"
        aria-label="Alertas e ações urgentes"
        aria-busy="true"
      >
        <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
          {[0, 1, 2].map(item => (
            <div key={item} className="h-24 rounded-xl bg-quantum-bgSecondary animate-pulse" />
          ))}
        </div>
      </section>
    );
  }

  if (actionItems.length === 0 && coverageNotice) {
    return (
      <section aria-label="Alertas e ações urgentes" className="rounded-xl border border-quantum-border bg-quantum-card p-4">
        <h2 className="text-sm font-semibold text-quantum-fg">Alertas</h2>
        <p role="status" className="text-xs text-quantum-fgMuted">{coverageNotice}</p>
      </section>
    );
  }

  if (actionItems.length === 0 && otherWarning) {
    return (
      <section aria-label="Alertas e ações urgentes" className="rounded-xl border border-quantum-border bg-quantum-card p-4">
        <h2 className="text-sm font-semibold text-quantum-fg">Alertas</h2>
        <p className="text-xs text-quantum-fgMuted">Nenhum orçamento estourado, fatura próxima ou despesa fixa vencendo.</p>
        <p role="status" className="mt-1 text-xs font-semibold text-[var(--q-badge-warning-fg)]">{otherWarning}</p>
      </section>
    );
  }

  if (actionItems.length === 0) {
    return (
      // Tudo certo: uma linha discreta, sem ocupar a abertura como um quadro.
      <div className="flex items-center gap-2 px-4 py-2 bg-quantum-accent/5 border border-quantum-accent/20 rounded-xl text-sm">
        <CheckCircle2 aria-hidden="true" className="w-4 h-4 text-quantum-accent shrink-0" />
        <p className="min-w-0">
          <span className="font-semibold text-quantum-fg">Alertas — Tudo sob controle</span>
          <span aria-hidden="true" className="hidden sm:inline text-xs text-quantum-fgMuted"> · </span>
          <span className="hidden sm:inline text-xs text-quantum-fgMuted">Sem alertas críticos, faturas próximas ou despesas vencendo.</span>
        </p>
      </div>
    );
  }

  const visibleItems = showAll ? actionItems : actionItems.slice(0, FIRST_ALERTS);
  const criticas = actionItems.filter(i => i.urgencia === 'critica').length;

  const URGENCIA_CONFIG = {
    critica: { border: 'border-red-500/30',   bg: 'bg-red-500/8',    icon: 'text-red-400',   badge: 'bg-red-500/15 text-red-400 border-red-500/30' },
    alta:    { border: 'border-amber-500/30',  bg: 'bg-amber-500/8',  icon: 'text-amber-400', badge: 'bg-amber-500/15 text-amber-400 border-amber-500/30' },
    media:   { border: 'border-blue-500/20',   bg: 'bg-blue-500/5',   icon: 'text-blue-400',  badge: 'bg-blue-500/10 text-blue-400 border-blue-500/20' },
  } as const;

  const TIPO_ICON = {
    fatura:     CreditCard,
    recorrente: Repeat,
    orcamento:  AlertTriangle,
  } as const;

  return (
    <section
      className="rounded-xl border border-quantum-border bg-quantum-card overflow-hidden"
      aria-label="Alertas e ações urgentes"
    >
      {/* Cabeçalho */}
      <div className="flex items-center justify-between gap-3 px-5 py-4 border-b border-quantum-border">
        <div className="flex items-center gap-2.5">
          <div className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${criticas > 0 ? 'bg-red-500/10 text-red-400 border border-red-500/25' : 'bg-amber-500/10 text-amber-400 border border-amber-500/25'}`}>
            <Zap className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-quantum-fg">Alertas</h2>
            <p className="text-[11px] text-quantum-fgMuted">
              {criticas > 0
                ? `${criticas} ${criticas > 1 ? 'alertas urgentes' : 'alerta urgente'}`
                : `${actionItems.length} ${actionItems.length > 1 ? 'itens' : 'item'} para sua atenção`}
            </p>
          </div>
        </div>
        <span className="text-[11px] text-quantum-fgMuted font-mono">{actionItems.length} {actionItems.length > 1 ? 'itens' : 'item'}</span>
      </div>

      {coverageNotice && (
        <p role="status" className="px-5 pt-3 text-xs text-quantum-fgMuted">{coverageNotice}</p>
      )}

      {/* Lista de ações */}
      <div className="p-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
        {visibleItems.map((item) => {
          const cfg = URGENCIA_CONFIG[item.urgencia];
          const Icon = TIPO_ICON[item.tipo];
          const showBudgetBar =
            item.tipo === 'orcamento' &&
            item.percentUsed !== undefined &&
            item.spentCents !== undefined &&
            item.limitCents !== undefined;
          const barColor = item.urgencia === 'critica' ? 'bg-red-400' : 'bg-amber-400';
          return (
            <button
              key={item.id}
              onClick={() => item.navTarget && setCurrentPage(item.navTarget)}
              className={`text-left flex flex-col p-4 rounded-xl border ${cfg.border} ${cfg.bg} hover:brightness-110 transition-colors group`}
              aria-label={item.titulo}
            >
              <div className="flex items-start gap-3 w-full">
                <div className={`p-1.5 rounded-lg bg-quantum-bgSecondary ${cfg.icon} shrink-0`}>
                  <Icon className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-quantum-fg truncate group-hover:text-quantum-accent transition-colors">
                    {item.titulo}
                  </p>
                  <p className="text-xs text-quantum-fgMuted mt-0.5 truncate">{item.descricao}</p>
                </div>
                <span className={`ml-auto shrink-0 text-[11px] font-semibold px-2 py-0.5 rounded-full border ${cfg.badge}`}>
                  {item.urgencia === 'critica' ? 'Urgente' : item.urgencia === 'alta' ? 'Em breve' : 'Esta semana'}
                </span>
              </div>

              {showBudgetBar && (
                <>
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-quantum-border/50">
                    <div
                      className={`h-full rounded-full ${barColor}`}
                      style={{ width: `${Math.min(item.percentUsed as number, 100)}%` }}
                    />
                  </div>
                  <div className="mt-2 flex items-baseline justify-between gap-3 text-[11px] w-full">
                    <span className="font-mono font-semibold text-quantum-fg">
                      {formatCurrency(item.spentCents, { cents: true })}
                    </span>
                    <span className="text-quantum-fgMuted">
                      de {formatCurrency(item.limitCents, { cents: true })}
                    </span>
                  </div>
                </>
              )}
            </button>
          );
        })}
      </div>
      {actionItems.length > FIRST_ALERTS && (
        <div className="px-4 pb-4">
          <button type="button" aria-expanded={showAll} onClick={() => setShowAll(v => !v)} className="btn-quantum-secondary w-full">
            {showAll ? 'Mostrar menos' : `Ver mais ${actionItems.length - FIRST_ALERTS}`}
          </button>
        </div>
      )}
    </section>
  );
}
