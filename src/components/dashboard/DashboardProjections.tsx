import { lazy, Suspense, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import { ChevronRight, Info, Landmark } from 'lucide-react';
import type { TimeRange, useDashboardData } from '../../hooks/useFinancialData';
import { DashboardSection, Spinner } from '../../shared/components/ui';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import KPICards from '../KPICards';
import WeeklyCashflowWidget from '../WeeklyCashflowWidget';
import type { HistoryCoverage } from './dashboardNotices';
import { itemVariants } from './motionVariants';

const ForecastWidget  = lazy(() => import('../ForecastWidget'));
const SurvivalHeatmap = lazy(() => import('../SurvivalHeatmap'));
const WealthKPIs      = lazy(() => import('../WealthKPIs'));
const DashboardCharts = lazy(() => import('../DashboardCharts'));

const PAGE_LINK = 'flex min-h-11 w-full items-center justify-between gap-3 rounded-xl border border-quantum-border bg-quantum-card px-4 py-2.5 text-sm font-semibold text-quantum-accent transition-colors hover:border-quantum-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent';

const TIME_RANGE_LABELS: { value: TimeRange; label: string }[] = [
  { value: '7d',  label: '7 dias'  },
  { value: '30d', label: '30 dias' },
  { value: '90d', label: '90 dias' },
  { value: 'all', label: 'Tudo'    },
];

export type ProjectionPart = 'previsao' | 'evolucao';

interface Props {
  part: ProjectionPart;
  onPartChange: (part: ProjectionPart) => void;
  historyCoverage: HistoryCoverage;
  historyLoadingMore: boolean;
  onLoadMoreHistory: (() => Promise<void>) | undefined;
  /** Lançamentos do mês escolhido. */
  transactions: Transaction[];
  /** Todo o histórico carregado. */
  history: Transaction[];
  balance: number;
  forecastInput: Pick<ComponentProps<typeof ForecastWidget>, 'timeline' | 'events' | 'isRegisteredBill'>;
  cashForecastNotice: string | null;
  weeklyCashflow: ComponentProps<typeof WeeklyCashflowWidget>;
  budgetSummary: { notice: string | null; loading: boolean; count: number; alertCount: number };
  pendingIncomeCents: Centavos;
  isCurrentMonth: boolean;
  currentMonth: number;
  currentYear: number;
  dashboard: ReturnType<typeof useDashboardData>;
  onNavigate: (page: string) => void;
}

/** Aba Projeções: previsão de caixa e evolução do período. */
export function DashboardProjections({
  part, onPartChange, historyCoverage, historyLoadingMore, onLoadMoreHistory, transactions, history, balance, forecastInput,
  cashForecastNotice, weeklyCashflow, budgetSummary, pendingIncomeCents, isCurrentMonth, currentMonth, currentYear,
  dashboard: { kpis, timelineData, categoryData, groupData, timeRange, setTimeRange, loading }, onNavigate,
}: Props) {
  return (
    <DashboardSection title="Análises & Projeções" icon={Landmark}>
      <div className="space-y-6 pt-2">
        <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>

          <div role="group" aria-label="O que mostrar" className="grid grid-cols-2 gap-1.5 rounded-xl border border-quantum-border bg-quantum-card/50 p-1.5">
            {([['previsao', 'Previsão'], ['evolucao', 'Evolução']] as const).map(([value, label]) => (
              <button
                type="button"
                key={value}
                onClick={() => onPartChange(value)}
                aria-pressed={part === value}
                className={`min-h-11 rounded-lg border px-2 text-sm font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                  part === value
                    ? 'border-quantum-accent/60 bg-quantum-accent/10 text-quantum-fg'
                    : 'border-transparent text-quantum-fgMuted hover:text-quantum-fg'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Cartões e gráficos dependem dos lançamentos locais, não dos totais do servidor. */}
          {historyCoverage !== 'complete' && (
            <div className="space-y-2">
              <p role="status" className="text-sm text-quantum-fgMuted">
                {historyCoverage === 'loading' ? 'Carregando histórico para os indicadores e gráficos…'
                  : historyCoverage === 'filtered' ? 'Indicadores e gráficos pausados. Remova os filtros em Movimentações.'
                  : historyCoverage === 'partial' ? 'Indicadores e gráficos pausados. Ainda faltam lançamentos no histórico.'
                  : 'Indicadores e gráficos indisponíveis. O histórico não pôde ser carregado.'}
              </p>
              {historyCoverage === 'partial' && onLoadMoreHistory && (
                <button type="button" className="btn-quantum-secondary" onClick={() => void onLoadMoreHistory()} disabled={historyLoadingMore}>
                  {historyLoadingMore ? 'Carregando lançamentos…' : 'Carregar mais lançamentos'}
                </button>
              )}
            </div>
          )}

          {part === 'previsao' && (<>
          {/* ── PROJEÇÃO QUÂNTICA ─────────────────────────────────── */}
          <motion.div variants={itemVariants} className="grid grid-cols-1 gap-6">
            <section aria-label="Projeção de Fluxo de Caixa" className="flex flex-col gap-2">
              <div className="flex items-center gap-2">
                <Landmark className="w-5 h-5 text-quantum-accent" />
                <h2 className="text-sm font-semibold text-quantum-fg">Projeção de Fluxo de Caixa</h2>
                <span title="Estimativa baseada no saldo de referência e no histórico de lançamentos."><Info className="w-4 h-4 text-quantum-fgMuted cursor-help" /></span>
              </div>
              {cashForecastNotice ? (
                <p role="status" className="text-sm text-quantum-fgMuted">{cashForecastNotice}</p>
              ) : (
                <div className="bg-quantum-card rounded-xl p-4 border border-quantum-border min-h-[320px]">
                  <ForecastWidget transactions={history} currentBalance={balance} {...forecastInput} />
                </div>
              )}
              <button type="button" className={PAGE_LINK} onClick={() => onNavigate('timeline')}>
                Ver 90 dias, com cenários
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
            </section>
          </motion.div>

          <motion.div variants={itemVariants}>
            <WeeklyCashflowWidget {...weeklyCashflow} />
          </motion.div>

          <section aria-label="Orçamentos do mês">
            {budgetSummary.notice === null ? (
              <button type="button" className={PAGE_LINK} onClick={() => onNavigate('planning')}>
                <span className="min-w-0 text-left">
                  Orçamentos do mês
                  <span className="block text-xs font-normal text-quantum-fgMuted">
                    {budgetSummary.loading ? 'Carregando orçamentos…'
                      : budgetSummary.count === 0 ? 'Nenhum orçamento criado'
                      : `${budgetSummary.count} ${budgetSummary.count === 1 ? 'categoria' : 'categorias'} · ${budgetSummary.alertCount === 0 ? 'nenhuma em atenção' : `${budgetSummary.alertCount} em atenção`}`}
                  </span>
                </span>
                <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0" />
              </button>
            ) : (
              <p role="status" className="text-sm text-quantum-fgMuted">{budgetSummary.notice}</p>
            )}
          </section>
          </>)}

          {part === 'evolucao' && (<>
          {historyCoverage === 'complete' && (
            <>
              <motion.div variants={itemVariants}>
                <KPICards
                  transactions={transactions}
                  currentPeriod={isCurrentMonth}
                  pendingIncomeCents={isCurrentMonth ? pendingIncomeCents : undefined}
                />
              </motion.div>
              <motion.div variants={itemVariants} className="space-y-4">
                <div className="grid grid-cols-4 items-center gap-2 sm:flex" role="group" aria-label="Período dos gráficos">
                  <span className="hidden text-xs font-semibold text-quantum-fgMuted mr-1 sm:inline">Período:</span>
                  {TIME_RANGE_LABELS.map(({ value, label }) => (
                    <button
                      type="button"
                      key={value}
                      onClick={() => setTimeRange(value)}
                      aria-pressed={timeRange === value}
                      className={`min-h-11 px-1 py-1.5 sm:px-4 rounded-xl text-xs font-semibold transition-colors border ${
                        timeRange === value
                          ? 'bg-quantum-accent/20 text-quantum-accent border-quantum-accent/40'
                          : 'bg-quantum-card text-quantum-fgMuted border-quantum-border hover:border-quantum-accent/30 hover:text-quantum-fg'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <WealthKPIs kpis={kpis} loading={loading} />
                <DashboardCharts timelineData={timelineData} categoryData={categoryData} groupData={groupData} />
              </motion.div>
            </>
          )}

          {/* ── MAPA DE CALOR ─────────────────────────────────────── */}
          <motion.div variants={itemVariants}>
            <SurvivalHeatmap transactions={transactions} currentMonth={currentMonth} currentYear={currentYear} />
          </motion.div>

          </>)}

        </Suspense>
      </div>
    </DashboardSection>
  );
}
