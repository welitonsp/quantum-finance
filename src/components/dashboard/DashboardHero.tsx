import type { ComponentType } from 'react';
import { motion } from 'framer-motion';
import CountUp from 'react-countup';
import Decimal from 'decimal.js';
import { ArrowRightLeft, TrendingDown, TrendingUp } from 'lucide-react';

import { HealthGauge } from '../HealthGauge';
import { SparkLine } from '../SparkLine';
import type { Transaction } from '../../shared/types/transaction';
import { formatCurrency, formatPercent, roundForDisplay } from '../../utils/formatters';

interface DashboardHeroProps {
  saldo: number;
  receitas: number;
  despesas: number;
  /** Aplicações menos resgates do mês, em reais (fora de entradas e saídas). */
  investido?: number;
  incomeDelta: number;
  /** null = conta sem dados financeiros: exibe estado neutro, sem score/diagnóstico. */
  score: number | null;
  /** Com score null: true = primeiro snapshot ainda carregando (placeholder neutro). */
  scoreLoading?: boolean;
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
  receitas,
  despesas,
  investido = 0,
  incomeDelta,
  score,
  scoreLoading = false,
  color,
  status,
  rec,
  glowColor,
  badgeColor,
  StatusIcon,
  txSet,
  onNewTransaction,
}: DashboardHeroProps) {
  const hasScore = score !== null;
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
    <motion.div variants={heroVariants} className="relative bg-quantum-card/40 backdrop-blur-xl border border-quantum-border rounded-3xl p-6 md:p-8 overflow-hidden transition-all hover:shadow-2xl">
      {hasScore && (
        <div className={`absolute top-0 right-0 w-[500px] h-[500px] blur-[100px] opacity-20 rounded-full ${glowColor} -translate-y-1/2 translate-x-1/3 animate-slow-rotate`} />
      )}

      <div className="relative z-10 flex flex-col xl:flex-row gap-8">
        <div className="flex flex-col sm:flex-row items-start gap-6 flex-1 min-w-0">
          {hasScore ? (
            <HealthGauge score={score} color={color} />
          ) : (
            <div
              className="relative w-32 h-32 flex-shrink-0 rounded-full border-[7px] border-quantum-border flex flex-col items-center justify-center gap-0.5"
              aria-label={scoreLoading ? 'Score de saúde financeira: carregando' : 'Score de saúde financeira: sem dados ainda'}
            >
              <span className="font-mono text-3xl font-bold text-quantum-fgMuted leading-none">{scoreLoading ? '…' : '—'}</span>
              <span className="text-[8px] font-bold tracking-[0.12em] uppercase text-quantum-fgMuted">{scoreLoading ? 'Carregando' : 'Sem dados'}</span>
            </div>
          )}
          <div className="flex-1 min-w-0 w-full">
            <p className="text-quantum-fgMuted font-bold uppercase text-xs tracking-wider mb-1">Saldo em Caixa</p>
            <div className="flex flex-wrap items-baseline gap-3 mb-3">
              <h1 className="text-3xl sm:text-4xl md:text-5xl font-black text-quantum-fg tracking-tighter font-mono break-all">
                <CountUp end={saldo} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />
              </h1>
              {hasScore && savingsBadge && (
                <div className={`flex items-center gap-1 text-sm font-bold px-3 py-1.5 rounded-xl ${savingsBadge.tone === 'up' ? 'bg-emerald-500/20 text-emerald-400' : 'bg-red-500/20 text-red-400'}`}>
                  {savingsBadge.tone === 'up' ? <TrendingUp className="w-4 h-4" aria-hidden="true" /> : <TrendingDown className="w-4 h-4" aria-hidden="true" />}
                  {savingsBadge.text}
                </div>
              )}
            </div>

            {hasScore ? (
              <>
                <div className="flex flex-wrap items-center gap-3 mb-4">
                  <div className={`flex items-center gap-2 px-3 py-1.5 rounded-xl text-xs font-bold border ${badgeColor}`}>
                    <StatusIcon className="w-4 h-4" />
                    {status}
                  </div>
                </div>

                <div className={`p-3 bg-quantum-bg/80 border border-quantum-border rounded-xl border-l-4 ${color === 'emerald' ? 'border-l-emerald-500' : color === 'amber' ? 'border-l-amber-500' : 'border-l-red-500'}`}>
                  <span className="font-bold text-quantum-fg uppercase text-[10px] tracking-wider mr-2">Status Operacional:</span>
                  <span className="text-quantum-fg text-sm">{rec}</span>
                </div>
              </>
            ) : scoreLoading ? null : (
              <div className="p-3 bg-quantum-bg/80 border border-quantum-border rounded-xl border-l-4 border-l-quantum-border">
                <span className="font-bold text-quantum-fg uppercase text-[10px] tracking-wider mr-2">Sem dados ainda:</span>
                <span className="text-quantum-fgMuted text-sm">Registre ou importe suas transações para ver seu diagnóstico.</span>
              </div>
            )}
          </div>
        </div>

        <div className="flex flex-col items-end gap-3 xl:min-w-[260px]">
          <div className="flex flex-col items-end gap-1">
            <span className="text-[9px] font-bold text-quantum-fgMuted uppercase tracking-wider">Tendência 6M</span>
            <SparkLine transactions={txSet} />
          </div>
          <motion.button
            whileHover={{ scale: 1.02 }}
            whileTap={{ scale: 0.98 }}
            onClick={onNewTransaction}
            aria-label="Nova transação"
            className="w-full flex items-center justify-center gap-2 px-5 py-3 bg-gradient-to-r from-cyan-600 to-cyan-500 hover:from-cyan-500 hover:to-cyan-400 rounded-xl font-bold text-white text-sm transition-shadow focus:outline-none focus:ring-2 focus:ring-cyan-500/50 shadow-lg shadow-cyan-500/20"
          >
            <ArrowRightLeft className="w-4 h-4" />
            Nova Movimentação
          </motion.button>
          <div className="grid grid-cols-2 gap-3 w-full">
            <div className="bg-quantum-card border border-quantum-border rounded-xl p-3 text-center">
              <p className="text-[9px] uppercase text-quantum-fgMuted mb-1">Entradas (Mês)</p>
              <p className="text-sm font-bold text-emerald-400 font-mono">
                <CountUp end={receitas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />
              </p>
            </div>
            <div className="bg-quantum-card border border-quantum-border rounded-xl p-3 text-center">
              <p className="text-[9px] uppercase text-quantum-fgMuted mb-1">Saídas (Mês)</p>
              <p className="text-sm font-bold text-red-400 font-mono">
                <CountUp end={despesas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />
              </p>
            </div>
          </div>
          {investido !== 0 && (
            <div className="w-full bg-quantum-card border border-quantum-border rounded-xl p-3 text-center" title="Aplicações menos resgates: não contam como entrada nem saída">
              <p className="text-[9px] uppercase text-quantum-fgMuted mb-1">Investido (Mês)</p>
              <p className="text-sm font-bold text-quantum-fg font-mono">
                {formatCurrency(investido)}
              </p>
            </div>
          )}
        </div>
      </div>
    </motion.div>
  );
}
