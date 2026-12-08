import type { ComponentType } from 'react';
import { motion } from 'framer-motion';
import CountUp from 'react-countup';
import Decimal from 'decimal.js';
import { ArrowRightLeft, TrendingDown, TrendingUp } from 'lucide-react';

import { Button } from '../../shared/components/ui/Button';
import { HealthGauge } from '../HealthGauge';
import { SparkLine } from '../SparkLine';
import type { Transaction } from '../../shared/types/transaction';
import { formatCurrency, formatPercent, roundForDisplay } from '../../utils/formatters';

interface DashboardHeroProps {
  saldo: number;
  balanceNotice?: string | undefined;
  historyReady?: boolean;
  receitas: number;
  despesas: number;
  monthlyTotalsStatus?: 'partial' | 'unavailable' | undefined;
  /** Aplicações menos resgates do mês, em reais (fora de entradas e saídas). */
  investido?: number;
  incomeDelta: number;
  /** null = conta sem dados financeiros: exibe estado neutro, sem score/diagnóstico. */
  score: number | null;
  /** Com score null: true = primeiro snapshot ainda carregando (placeholder neutro). */
  scoreLoading?: boolean;
  scoreUnavailable?: boolean;
  color: string;
  status: string;
  rec: string;
  glowColor: string;
  badgeColor: string;
  StatusIcon: ComponentType<{ className?: string }>;
  txSet: Transaction[];
  onNewTransaction: () => void;
}

const heroVariants = {
  hidden:  { opacity: 0, y: 30 },
  visible: { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 80, damping: 15 } },
};

export function DashboardHero({
  saldo,
  balanceNotice,
  historyReady = true,
  receitas,
  despesas,
  monthlyTotalsStatus,
  investido = 0,
  incomeDelta,
  score,
  scoreLoading = false,
  scoreUnavailable = false,
  color,
  status,
  rec,
  badgeColor,
  StatusIcon,
  txSet,
  onNewTransaction,
}: DashboardHeroProps) {
  const hasScore = score !== null;
  const scorePlaceholder = scoreLoading ? 'Carregando' : scoreUnavailable ? 'Indisponível' : 'Sem dados';
  const scorePlaceholderLabel = scoreLoading ? 'carregando' : scoreUnavailable ? 'indisponível' : 'sem dados ainda';
  // Cor/ícone pelo mesmo valor arredondado que o texto exibe (evita "0,0%" em vermelho).
  const incomeDeltaShown = roundForDisplay(incomeDelta, 1);
  // Gastou mais do que entrou: mostra o déficit em reais. O percentual com
  // valor absoluto virava "90.525,0% retidos" num mês com R$ 0,08 de entrada.
  const deficit = new Decimal(despesas).minus(receitas).toNumber();
  const savingsBadge: { tone: 'up' | 'down'; text: string } | null =
    receitas > 0 && incomeDeltaShown >= 0
      ? { tone: 'up', text: `${formatPercent(incomeDeltaShown, 1)} retidos` }
      : deficit > 0
        ? { tone: 'down', text: `Gastou ${formatCurrency(deficit)} a mais do que entrou` }
        : null;
  return (
    <motion.section aria-label="Resumo financeiro" variants={heroVariants} className="relative bg-quantum-card border border-quantum-border rounded-2xl p-4 sm:p-6 overflow-hidden">

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.65fr)] gap-6">
        <div className="flex flex-col-reverse sm:flex-row-reverse items-start gap-5 min-w-0">
          {hasScore ? (
            <HealthGauge score={score} color={color} />
          ) : (
            <div
              className="relative w-32 h-32 flex-shrink-0 rounded-full border-[7px] border-quantum-border flex flex-col items-center justify-center gap-0.5"
              aria-label={`Score de saúde financeira: ${scorePlaceholderLabel}`}
            >
              <span className="font-mono text-3xl font-semibold text-quantum-fgMuted leading-none">{scoreLoading ? '…' : '—'}</span>
              <span className="text-[11px] font-semibold text-quantum-fgMuted">{scorePlaceholder}</span>
            </div>
          )}
          <div className="flex-1 min-w-0 w-full">
            <p className="text-quantum-fgMuted font-medium text-sm mb-2">Saldo em Caixa</p>
            <div className="flex flex-wrap items-baseline gap-3 mb-3">
              <h1 className="text-2xl sm:text-3xl lg:text-4xl font-semibold text-quantum-fg tracking-tight font-mono tabular-nums break-words [overflow-wrap:anywhere]">
                {balanceNotice ? '—' : <CountUp end={saldo} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
              </h1>
              {hasScore && !monthlyTotalsStatus && savingsBadge && (
                <div className={`flex items-center gap-1 text-sm font-semibold px-3 py-1.5 rounded-xl ${savingsBadge.tone === 'up' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                  {savingsBadge.tone === 'up' ? <TrendingUp className="w-4 h-4" aria-hidden="true" /> : <TrendingDown className="w-4 h-4" aria-hidden="true" />}
                  {savingsBadge.text}
                </div>
              )}
            </div>

            {balanceNotice && <p role="status" className="mb-3 text-sm text-quantum-fgMuted">{balanceNotice}</p>}

            {hasScore ? (
              <>
                <div className="flex flex-wrap items-center gap-3 mb-4">
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-semibold border ${badgeColor}`}>
                    <StatusIcon className="w-4 h-4" />
                    {status}
                  </div>
                </div>

                <div className={`p-3 bg-quantum-bg/80 border border-quantum-border rounded-xl border-l-4 ${color === 'emerald' ? 'border-l-emerald-500' : color === 'amber' ? 'border-l-amber-500' : 'border-l-red-500'}`}>
                  <span className="font-semibold text-quantum-fg text-[11px] mr-2">Status Operacional:</span>
                  <span className="text-quantum-fg text-sm">{rec}</span>
                </div>
              </>
            ) : scoreLoading || scoreUnavailable ? null : (
              <div className="p-3 bg-quantum-bg/80 border border-quantum-border rounded-xl border-l-4 border-l-quantum-border">
                <span className="font-semibold text-quantum-fg text-[11px] mr-2">Sem dados ainda:</span>
                <span className="text-quantum-fgMuted text-sm">Registre ou importe suas transações para ver seu diagnóstico.</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col gap-3 min-w-0">
          <div className="flex flex-col items-start gap-2">
            <span className="text-xs font-medium text-quantum-fgMuted">Tendência 6M</span>
            {historyReady ? <SparkLine transactions={txSet} /> : (
              <span className="text-xs text-quantum-fgMuted">Aguardando histórico completo.</span>
            )}
          </div>
          <Button variant="primary" size="lg" icon={ArrowRightLeft} onClick={onNewTransaction} aria-label="Nova transação" className="w-full">
            Nova Movimentação
          </Button>
          {monthlyTotalsStatus && (
            <p role="status" className="text-sm text-quantum-fgMuted">
              {monthlyTotalsStatus === 'partial'
                ? 'Totais do mês parciais com base nas transações carregadas.'
                : 'Totais do mês indisponíveis.'}
            </p>
          )}
          <div className="grid grid-cols-2 gap-3 w-full">
            <div className="bg-quantum-bgSecondary border border-quantum-border rounded-xl p-3 min-w-0">
              <p className="text-xs font-medium text-quantum-fgMuted mb-2">Entradas (Mês)</p>
              <p className="text-base font-semibold text-[var(--q-badge-success-fg)] font-mono tabular-nums [overflow-wrap:anywhere]">
                {monthlyTotalsStatus === 'unavailable' ? '—' : <CountUp end={receitas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
              </p>
            </div>
            <div className="bg-quantum-bgSecondary border border-quantum-border rounded-xl p-3 min-w-0">
              <p className="text-xs font-medium text-quantum-fgMuted mb-2">Saídas (Mês)</p>
              <p className="text-base font-semibold text-[var(--q-badge-danger-fg)] font-mono tabular-nums [overflow-wrap:anywhere]">
                {monthlyTotalsStatus === 'unavailable' ? '—' : <CountUp end={despesas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
              </p>
            </div>
          </div>
          {investido !== 0 && (
            <div className="w-full bg-quantum-bgSecondary border border-quantum-border rounded-xl p-3 min-w-0" title="Aplicações menos resgates: não contam como entrada nem saída">
              <p className="text-xs font-medium text-quantum-fgMuted mb-2">Investido (Mês)</p>
              <p className="text-base font-semibold text-quantum-fg font-mono tabular-nums [overflow-wrap:anywhere]">
                {formatCurrency(investido)}
              </p>
            </div>
          )}
        </div>
      </div>
    </motion.section>
  );
}
