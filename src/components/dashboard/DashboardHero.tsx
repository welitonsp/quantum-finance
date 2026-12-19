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
  /** Mês escolhido no topo por extenso ("novembro de 2026"): rotula o resumo e o score. */
  periodLabel?: string;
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
  StatusIcon,
  txSet,
  onNewTransaction,
  periodLabel,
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
  const toneChip = color === 'emerald'
    ? 'bg-quantum-accentDim text-[var(--q-badge-success-fg)] border-quantum-accent/20'
    : color === 'amber'
      ? 'bg-quantum-goldDim text-[var(--q-badge-warning-fg)] border-quantum-gold/25'
      : 'bg-quantum-redDim text-[var(--q-badge-danger-fg)] border-quantum-red/25';
  const showInvestido = investido !== 0;
  return (
    <motion.section aria-label="Resumo financeiro" variants={heroVariants} className="space-y-5">
      <div className="flex flex-wrap items-stretch gap-4">
        {/* Saldo: cartão verde da proposta aprovada (07/12). */}
        <div className="relative isolate min-w-0 flex-[1.65_1_28rem] overflow-hidden rounded-[19px] bg-gradient-to-br from-[#063e32] via-[#07543e] to-[#14674a] px-6 pt-6 pb-5 sm:px-7 text-[#f5fff7] flex flex-col min-h-[205px]">
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2 opacity-60 [mask-image:linear-gradient(90deg,transparent,#000_47%)]">
            {[260, 340, 420].map(size => (
              <i key={size} className="absolute left-[88%] top-[12%] rounded-[42%_49%_45%_43%] border border-[rgba(171,228,169,0.3)] -translate-x-1/2 -translate-y-1/2 -rotate-[34deg] scale-x-[0.76]" style={{ width: size, height: size }} />
            ))}
          </div>
          {/* Saldo é sempre o de hoje, qualquer que seja o mês do topo (QF-06). */}
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[15px] font-medium text-[#e1f6e9]">Saldo em Caixa</p>
            <span className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[12px] font-semibold text-[#d7eddd]">Hoje</span>
          </div>
          <div className="mt-2 mb-5 flex flex-wrap items-baseline gap-3">
            <h1 className="font-mono font-semibold leading-[1.12] tracking-[-0.055em] text-[clamp(32px,3.5vw,52px)] break-words [overflow-wrap:anywhere]">
              {balanceNotice ? '—' : <CountUp end={saldo} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
            </h1>
          </div>

          {balanceNotice && <p role="status" className="-mt-2 mb-4 text-sm text-[#d7eddd]">{balanceNotice}</p>}

          <div className="mt-auto flex flex-col gap-3 border-t border-white/20 pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
            <div className="min-w-0 text-sm">
              {hasScore ? (
                <p>
                  <span className="mr-2 text-[12px] font-semibold text-[#d7eddd]">Status Operacional:</span>
                  <span className="text-[#f5fff7]">{rec}</span>
                </p>
              ) : scoreLoading || scoreUnavailable ? null : (
                <p>
                  <span className="mr-2 text-[12px] font-semibold text-[#d7eddd]">Sem dados ainda:</span>
                  <span className="text-[#e1f6e9]">Registre ou importe suas transações para ver seu diagnóstico.</span>
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onNewTransaction}
              aria-label="Nova transação"
              className="inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-[10px] bg-[#f5fff7] px-4 text-sm font-semibold text-[#07543e] transition-colors hover:bg-white"
            >
              <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
              Nova Movimentação
            </button>
          </div>
        </div>

        {/* Saúde financeira: score e tendência que o app já calcula. */}
        <div className="min-w-0 flex-[1_1_20rem] rounded-[19px] border border-quantum-border bg-quantum-card p-5 sm:p-6 flex flex-col">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-lg font-semibold tracking-tight text-quantum-fg">Saúde financeira</h2>
              {periodLabel && <p className="text-[12px] text-quantum-fgMuted">Mês de {periodLabel}</p>}
            </div>
            {hasScore && status && (
              <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${toneChip}`}>
                <StatusIcon className="w-3.5 h-3.5" />
                <span className="lowercase first-letter:uppercase">{status}</span>
              </span>
            )}
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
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
            <div className="flex min-w-0 flex-col items-start gap-2">
              <span className="text-[13px] font-medium text-quantum-fgMuted">Tendência 6M</span>
              {historyReady ? <SparkLine transactions={txSet} /> : (
                <span className="text-xs text-quantum-fgMuted">Aguardando histórico completo.</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Resumo do mês: painel único com divisórias, como na proposta. */}
      <div>
        <div className="mb-2.5 flex flex-wrap items-center gap-x-3 gap-y-2">
          <h2 className="text-lg font-semibold tracking-tight text-quantum-fg">
            {periodLabel ? `Resumo de ${periodLabel}` : 'Resumo do mês'}
          </h2>
          {/* Retenção do mês escolhido: fica no resumo do mês, não no saldo de hoje. */}
          {hasScore && !monthlyTotalsStatus && savingsBadge && (
            <span className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[12px] font-semibold ${savingsBadge.tone === 'up' ? 'bg-quantum-accentDim text-[var(--q-badge-success-fg)] border-quantum-accent/20' : 'bg-quantum-redDim text-[var(--q-badge-danger-fg)] border-quantum-red/25'}`}>
              {savingsBadge.tone === 'up' ? <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" /> : <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />}
              {savingsBadge.text}
            </span>
          )}
        </div>
        {monthlyTotalsStatus && (
          <p role="status" className="mb-2.5 text-sm text-quantum-fgMuted">
            {monthlyTotalsStatus === 'partial'
              ? 'Totais do mês parciais com base nas transações carregadas.'
              : 'Totais do mês indisponíveis.'}
          </p>
        )}
        <div className={`grid overflow-hidden rounded-[19px] border border-quantum-border bg-quantum-card grid-cols-2 ${showInvestido ? 'sm:grid-cols-[1fr_1fr_1.16fr]' : ''}`}>
          <div className="min-w-0 px-5 py-4 sm:px-[21px] sm:py-[18px]">
            <p className="text-[13px] font-medium text-quantum-fgMuted">Entradas (Mês)</p>
            <p className="mt-2 text-[clamp(20px,1.9vw,30px)] font-semibold leading-[1.12] tracking-[-0.04em] text-[var(--q-badge-success-fg)] font-mono tabular-nums [overflow-wrap:anywhere]">
              {monthlyTotalsStatus === 'unavailable' ? '—' : <CountUp end={receitas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
            </p>
          </div>
          <div className="min-w-0 border-l border-quantum-border px-5 py-4 sm:px-[21px] sm:py-[18px]">
            <p className="text-[13px] font-medium text-quantum-fgMuted">Saídas (Mês)</p>
            <p className="mt-2 text-[clamp(20px,1.9vw,30px)] font-semibold leading-[1.12] tracking-[-0.04em] text-[var(--q-badge-danger-fg)] font-mono tabular-nums [overflow-wrap:anywhere]">
              {monthlyTotalsStatus === 'unavailable' ? '—' : <CountUp end={despesas} duration={2} separator="." decimal="," decimals={2} prefix="R$ " />}
            </p>
          </div>
          {showInvestido && (
            <div className="col-span-2 sm:col-span-1 min-w-0 border-t sm:border-t-0 sm:border-l border-quantum-border bg-quantum-accentDim px-5 py-4 sm:px-[21px] sm:py-[18px]" title="Aplicações menos resgates: não contam como entrada nem saída">
              <p className="text-[13px] font-medium text-quantum-fgMuted">Investido (Mês)</p>
              <p className="mt-2 text-[clamp(20px,1.9vw,30px)] font-semibold leading-[1.12] tracking-[-0.04em] text-quantum-fg font-mono tabular-nums [overflow-wrap:anywhere]">
                {formatCurrency(investido)}
              </p>
              <p className="mt-1 text-[12px] text-quantum-fgMuted">Fora de entradas e saídas</p>
            </div>
          )}
        </div>
      </div>
    </motion.section>
  );
}
