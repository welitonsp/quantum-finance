import { useMemo, useState } from 'react';
import {
  AlertTriangle, CreditCard, Repeat, CheckCircle2,
} from 'lucide-react';
import { useNavigation } from '../contexts/NavigationContext';
import { formatBRL, toCentavos } from '../shared/types/money';
import { formatCurrency, formatPercent } from '../utils/formatters';
import type { RecurringTask, CreditCardWithMetrics } from '../shared/types/transaction';
import { nextCardMonthlyDate } from '../lib/cardCalendar';
import { nextPendingRecurringDueDate } from '../features/simulation/recurringDueDate';
import { todayLocalISO } from '../shared/lib/txDate';
import type { DashboardBudgetAlert } from '../utils/dashboardUtils';

type SourceStatus = 'loading' | 'unavailable' | 'ready';

interface Props {
  budgetAlerts: DashboardBudgetAlert[];
  todayISO?: string;
  cashRisk?: { shortfall?: number; date: string; closesPositive: boolean };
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
  tipo: 'fatura' | 'recorrente' | 'orcamento' | 'projecao';
  titulo: string;
  /** Texto curto da linha; o título completo segue como nome acessível. */
  nome?: string;
  descricao: string;
  urgencia: 'critica' | 'alta' | 'media';
  navTarget?: string;
  daysUntil?: number;
  month?: string;
  /** Presentes apenas em itens de orçamento (tipo 'orcamento') para a barra de progresso. */
  percentUsed?: number;
  spentCents?: number;
  limitCents?: number;
}

function diasParaRecorrente(task: RecurringTask, today: Date): number | null {
  const next = nextPendingRecurringDueDate(today, task);
  return next ? Math.round((next.getTime() - today.getTime()) / 86_400_000) : null;
}

/** Os mais urgentes vêm primeiro; o resto abre em "Ver mais". */
const FIRST_ALERTS = 3;

export default function CentroComandoWidget({
  budgetAlerts, todayISO = todayLocalISO(), cashRisk, budgetCoverageNotice, recurringTasks, recurringStatus, cards, cardsStatus, invoiceHistoryReady, cardsWithUnconfirmedPayment, loading = false, otherWarning = null,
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
    if (cashRisk) {
      const date = cashRisk.date.split('-').reverse().join('/');
      items.push({
        id: `cash-risk-${cashRisk.date}`, tipo: 'projecao',
        titulo: cashRisk.date === todayISO ? 'Caixa de hoje negativo' : `Risco de falta de caixa em ${date}`,
        descricao: (cashRisk.shortfall ? `Faltam ${formatBRL(cashRisk.shortfall)}. ` : '') + (cashRisk.closesPositive
          ? 'Mesmo com fechamento estimado positivo. Confira a projeção.'
          : 'Confira a projeção e os compromissos antes de gastar.'),
        urgencia: 'critica', navTarget: 'hoje-projecoes',
        daysUntil: Math.max(0, Math.round((Date.parse(cashRisk.date) - Date.parse(todayISO)) / 86_400_000)),
      });
    }

    // 1. Orçamentos — críticos (>100%, urgência crítica) e em atenção (≥80%, urgência média)
    for (const alert of budgetAlerts.filter(a => a.month === todayISO.slice(0, 7))) {
      if (alert.status === 'critical') {
        items.push({
          id:          `budget-${alert.id}`,
          tipo:        'orcamento',
          titulo:      `Orçamento ${alert.percentUsed === 100 ? "atingido" : "estourado"}: ${alert.category}`,
          nome:        alert.category,
          descricao:   `${formatPercent(alert.percentUsed, 0)} do limite atingido em ${alert.month}`,
          urgencia:    'critica',
          navTarget:   'reports',
          month:       alert.month,
          percentUsed: alert.percentUsed,
          spentCents:  alert.spentCents,
          limitCents:  alert.limitCents,
        });
      } else if (alert.status === 'attention') {
        items.push({
          id:          `budget-${alert.id}`,
          tipo:        'orcamento',
          titulo:      `Orçamento em atenção: ${alert.category}`,
          nome:        alert.category,
          descricao:   `${formatPercent(alert.percentUsed, 0)} do limite usado em ${alert.month}`,
          urgencia:    'media',
          navTarget:   'reports',
          month:       alert.month,
          percentUsed: alert.percentUsed,
          spentCents:  alert.spentCents,
          limitCents:  alert.limitCents,
        });
      }
    }

    // 2. Faturas de cartão fechando em ≤7 dias
    const today = new Date(`${todayISO}T00:00:00`);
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
          daysUntil: dias,
        });
      }
    }

    // 3. Recorrentes vencendo em ≤5 dias (receita fixa não é chamada de despesa)
    const ativas = recurringStatus === 'ready' ? recurringTasks.filter(t => t.active) : [];
    for (const task of ativas) {
      const dias = diasParaRecorrente(task, today);
      if (dias !== null && dias <= 5) {
        items.push({
          id:        `rec-${task.id}`,
          tipo:      'recorrente',
          titulo:    `${task.type === 'entrada' ? 'Receita fixa' : 'Despesa fixa'} em ${dias === 0 ? 'hoje' : `${dias}d`}: ${task.description}`,
          descricao: task.value_cents !== undefined
            ? formatBRL(task.value_cents)
            : task.value !== null && task.value !== undefined ? formatBRL(toCentavos(task.value)) : task.description,
          urgencia:  dias === 0 ? 'critica' : dias <= 2 ? 'alta' : 'media',
          navTarget: 'contas-a-pagar',
          daysUntil: dias,
        });
      }
    }

    // Vencimentos de hoje antes de alertas de orçamento; depois urgência, data e ID.
    const order = { critica: 0, alta: 1, media: 2 };
    return items.sort((a, b) =>
      Number(b.tipo === 'projecao') - Number(a.tipo === 'projecao')
      || Number(b.tipo === 'recorrente' && b.daysUntil === 0) - Number(a.tipo === 'recorrente' && a.daysUntil === 0)
      || order[a.urgencia] - order[b.urgencia]
      || (a.daysUntil ?? 999) - (b.daysUntil ?? 999)
      || a.id.localeCompare(b.id));
  }, [budgetAlerts, todayISO, cashRisk, recurringTasks, recurringStatus, cards, cardsStatus, invoiceHistoryReady, cardsWithUnconfirmedPayment]);

  if (loading) {
    return (
      <section
        className="rounded-xl border border-quantum-border bg-quantum-card overflow-hidden"
        aria-label="Alertas e ações urgentes"
        aria-busy="true"
      >
        <div className="quantum-fill-row p-4 [--fill-min:18rem]">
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
    critica: { icon: 'text-[var(--q-badge-danger-fg)]',  bar: 'bg-[var(--q-badge-danger-fg)]',  label: 'Urgente' },
    alta:    { icon: 'text-[var(--q-badge-warning-fg)]', bar: 'bg-[var(--q-badge-warning-fg)]', label: 'Em breve' },
    media:   { icon: 'text-[var(--q-badge-warning-fg)]', bar: 'bg-[var(--q-badge-warning-fg)]', label: 'Esta semana' },
  } as const;

  const TIPO_ICON = {
    fatura:     CreditCard,
    recorrente: Repeat,
    orcamento:  AlertTriangle,
    projecao:   AlertTriangle,
  } as const;

  return (
    <section
      className="rounded-xl border border-quantum-border bg-quantum-card overflow-hidden"
      aria-label="Alertas e ações urgentes"
    >
      <div className="flex items-baseline justify-between gap-3 px-4 pt-4 sm:px-5">
        <h2 className="text-sm font-semibold text-quantum-fg">Alertas</h2>
        <p className="text-xs text-quantum-fgMuted">
          {criticas > 0
            ? `${criticas} ${criticas > 1 ? 'urgentes' : 'urgente'} de ${actionItems.length}`
            : `${actionItems.length} para sua atenção`}
        </p>
      </div>

      {(coverageNotice || otherWarning) && (
        <p role="status" className="px-5 pt-3 text-xs text-quantum-fgMuted">{[coverageNotice, otherWarning].filter(Boolean).join(' ')}</p>
      )}

      {/* Lista de ações: uma linha por aviso, sem um quadro dentro do outro. */}
      <ul className="quantum-fill-row !gap-x-6 !gap-y-0 px-4 pt-2 sm:px-5 [--fill-min:18rem]">
        {visibleItems.map((item) => {
          const cfg = URGENCIA_CONFIG[item.urgencia];
          const Icon = TIPO_ICON[item.tipo];
          const isBudget = item.percentUsed !== undefined && item.spentCents !== undefined && item.limitCents !== undefined;
          return (
            <li key={item.id} className="min-w-0 border-t border-quantum-border first:border-t-0 lg:[&:nth-child(-n+3)]:border-t-0">
              <button
                type="button"
                onClick={() => item.navTarget && setCurrentPage(item.navTarget)}
                className="group flex min-h-[60px] w-full items-center gap-3 rounded py-2.5 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
                aria-label={item.titulo}
              >
                <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${cfg.icon}`} />
                <span className="min-w-0 flex-1">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="min-w-0 break-words text-sm font-medium text-quantum-fg group-hover:text-quantum-accent">{item.nome ?? item.titulo}</span>
                    <span className={`shrink-0 text-xs font-semibold tabular-nums ${cfg.icon}`}>
                      {isBudget ? `${formatPercent(item.percentUsed as number, 0)} do limite` : cfg.label}
                    </span>
                  </span>
                  {isBudget && (
                    <span className="mt-1.5 block h-1 w-full overflow-hidden rounded-full bg-quantum-border">
                      <span className={`block h-full rounded-full ${cfg.bar}`} style={{ width: `${Math.min(item.percentUsed as number, 100)}%` }} />
                    </span>
                  )}
                  <span className="mt-1 block break-words text-xs tabular-nums text-quantum-fgMuted">
                    {isBudget
                      ? `${formatCurrency(item.spentCents, { cents: true })} de ${formatCurrency(item.limitCents, { cents: true })} no orçamento · ${item.month}`
                      : item.descricao}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {actionItems.length > FIRST_ALERTS && (
        <div className="border-t border-quantum-border px-4 sm:px-5">
          <button type="button" aria-expanded={showAll} onClick={() => setShowAll(v => !v)} className="min-h-11 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
            {showAll ? 'Mostrar menos' : `Ver mais ${actionItems.length - FIRST_ALERTS}`}
          </button>
        </div>
      )}
    </section>
  );
}
