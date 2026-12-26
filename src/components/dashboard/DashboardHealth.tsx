import { lazy, Suspense, type ComponentProps } from 'react';
import { motion } from 'framer-motion';
import { Activity } from 'lucide-react';
import type { useForecast } from '../../hooks/useForecast';
import { DashboardSection, Spinner } from '../../shared/components/ui';
import type { Transaction } from '../../shared/types/transaction';
import AnomalyAlerts from '../AnomalyAlerts';
import type FinancialHealthScoreCard from '../FinancialHealthScore';
import ProactiveBriefing from '../ProactiveBriefing';
import QuantumCopilotCards from '../QuantumCopilotCards';
import type { HistoryCoverage } from './dashboardNotices';
import { itemVariants } from './motionVariants';
import { PatrimonioHeroCard } from './PatrimonioHeroCard';

const FinancialHealthScore = lazy(() => import('../FinancialHealthScore'));

interface Props {
  empty: boolean;
  hasData: boolean;
  /** O que falta para mostrar score e patrimônio; nulo quando podem aparecer. */
  coverageNotice: string | null;
  score: ComponentProps<typeof FinancialHealthScoreCard>;
  copilot: ComponentProps<typeof QuantumCopilotCards>;
  transactions: Transaction[];
  historyCoverage: HistoryCoverage;
  briefingAllowed: boolean;
  /** Por que a projeção ficou fora do Briefing IA. */
  forecastNotice: string | null;
  briefing: Omit<ComponentProps<typeof ProactiveBriefing>, 'forecast' | 'monteCarloData'>;
  /** Nula quando a projeção não pode ser confirmada: o briefing usa só o histórico. */
  forecast: ReturnType<typeof useForecast> | null;
}

/** Aba Saúde: score, patrimônio, avaliações do Copilot e Briefing IA. */
export function DashboardHealth({
  empty, hasData, coverageNotice, score, copilot, transactions, historyCoverage, briefingAllowed, forecastNotice, briefing, forecast,
}: Props) {
  return (
    <DashboardSection title="Saúde Financeira" icon={Activity}>
      <div className="space-y-6 pt-2">
        <Suspense fallback={<div className="py-10 flex justify-center"><Spinner /></div>}>

          {empty && (
            <motion.div variants={itemVariants}>
              <div role="status" className="rounded-xl border border-quantum-border bg-quantum-card p-4 text-center">
                <p className="text-sm font-semibold text-quantum-fg">Sem dados ainda</p>
                <p className="text-xs text-quantum-fgMuted mt-1">
                  Registre ou importe suas transações para ver sua saúde financeira.
                </p>
              </div>
            </motion.div>
          )}

          {coverageNotice && (
            <p role="status" className="text-sm text-quantum-fgMuted">{coverageNotice}</p>
          )}
          {!coverageNotice && (
            <>
            {/* Um cartão só para o score: antes a mesma leitura aparecia em quatro. */}
            {hasData && (
              <motion.div variants={itemVariants}>
                <FinancialHealthScore {...score} />
              </motion.div>
            )}

            {/* Patrimônio líquido — ativos vs passivos */}
            <motion.div variants={itemVariants}>
              <PatrimonioHeroCard metrics={score.metrics} loading={score.loading} />
            </motion.div>
            </>
          )}

          {(copilot.insights.length > 0 || copilot.coverageNotice) && (
            <motion.div variants={itemVariants}>
              <QuantumCopilotCards {...copilot} />
            </motion.div>
          )}

          <motion.div variants={itemVariants}>
            <AnomalyAlerts transactions={transactions} />
          </motion.div>

          {hasData && briefingAllowed && historyCoverage !== 'loading' && historyCoverage !== 'complete' && (
            <p role="status" className="text-sm text-quantum-fgMuted">
              {historyCoverage === 'partial'
                ? 'Briefing IA pausado. Carregue os lançamentos restantes em Movimentações.'
                : historyCoverage === 'filtered'
                  ? 'Briefing IA pausado. Remova os filtros em Movimentações.'
                  : 'Briefing IA pausado. O histórico está indisponível.'}
            </p>
          )}

          {hasData && briefingAllowed && historyCoverage === 'complete' && (
          <motion.div variants={itemVariants}>
            {forecastNotice && <p role="status" className="mb-2 text-sm text-quantum-fgMuted">{forecastNotice}</p>}
              {/* Não reaproveitar texto de uma projeção anterior no resumo só de histórico. */}
            <ProactiveBriefing
                key={`${briefing.uid}:${briefing.timeRange}:${forecast ? 'com-projecao' : 'so-historico'}`}
                {...briefing}
                {...(forecast ? {
                  forecast,
                  monteCarloData: {
                    survivalRate:    forecast.survivalRate,
                    ruinProbability: forecast.ruinProbability,
                    riskLevel:       forecast.riskLevel,
                    insight:         forecast.insight,
                    mcLoading:       forecast.mcLoading,
                    mcError:         forecast.mcError,
                  },
                } : {})}
              />
          </motion.div>
          )}

        </Suspense>
      </div>
    </DashboardSection>
  );
}
