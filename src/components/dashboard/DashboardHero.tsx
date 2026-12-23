import type { ComponentType } from 'react';
import { motion } from 'framer-motion';
import Decimal from 'decimal.js';
import { ArrowDown, ArrowRightLeft, ArrowUp, ChevronRight, TrendingDown, TrendingUp } from 'lucide-react';

import type { Transaction } from '../../shared/types/transaction';
import { formatCurrency, formatPercent, roundForDisplay } from '../../utils/formatters';

interface DashboardHeroProps {
  saldo: number;
  balanceNotice?: string | undefined;
  /** Sem uso desde que a tendência foi para a seção Saúde Financeira. */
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
  /** true quando o topo mostra outro mês: o score diz de que mês é. */
  otherMonth?: boolean;
  /** Quantas contas formam o saldo; com `onOpenAccounts`, vira atalho. */
  accountCount?: number;
  onOpenAccounts?: () => void;
  onOpenHealth?: () => void;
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
  receitas,
  despesas,
  monthlyTotalsStatus,
  investido = 0,
  incomeDelta,
  score,
  scoreLoading = false,
  scoreUnavailable = false,
  status,
  rec,
  StatusIcon,
  onNewTransaction,
  periodLabel,
  otherMonth = false,
  accountCount = 0,
  onOpenAccounts,
  onOpenHealth,
}: DashboardHeroProps) {
  const hasScore = score !== null;
  const needsAction = status === 'ATENÇÃO' || status === 'CRÍTICO';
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
  const showInvestido = investido !== 0;
  const monthLabel = periodLabel ? `Resumo de ${periodLabel}` : 'Resumo do mês';
  return (
    <motion.section aria-label="Resumo financeiro" variants={heroVariants}>
      {/* Saldo, resumo do mês e saúde num só cartão, como nos apps de finanças mais usados. */}
      <div className="relative isolate min-w-0 overflow-hidden rounded-xl bg-gradient-to-br from-[#063e32] via-[#07543e] to-[#14674a] px-4 py-4 sm:px-7 sm:py-6 text-[#f5fff7] flex flex-col">
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 -z-10 w-1/2 opacity-60 [mask-image:linear-gradient(90deg,transparent,#000_47%)]">
          {[260, 340, 420].map(size => (
            <i key={size} className="absolute left-[88%] top-[12%] rounded-[42%_49%_45%_43%] border border-[rgba(171,228,169,0.3)] -translate-x-1/2 -translate-y-1/2 -rotate-[34deg] scale-x-[0.76]" style={{ width: size, height: size }} />
          ))}
        </div>
        {/* A grade reage ao espaço útil depois da navegação, não à largura da janela. */}
        <div className="mb-4 flex flex-wrap items-stretch gap-4 lg:gap-6">
          <div data-testid="hoje-caixa" className="min-w-0 flex-[1_1_17rem] flex flex-col justify-center py-1">
            {/* Saldo é sempre o de hoje, qualquer que seja o mês do topo (QF-06). */}
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-[15px] font-medium text-[#e1f6e9]">Saldo em Caixa</p>
              <span className="rounded-full border border-white/25 bg-white/10 px-2 py-0.5 text-[12px] font-semibold text-[#d7eddd]">Hoje</span>
            </div>
            <div className="mt-2 flex flex-wrap items-baseline gap-3">
              <h1 className="font-mono font-semibold leading-[1.12] tracking-[-0.055em] text-[clamp(26px,9vw,34px)] sm:text-[clamp(30px,3.4vw,54px)] break-words [overflow-wrap:anywhere]">
                {balanceNotice ? '—' : formatCurrency(saldo)}
              </h1>
            </div>

            {balanceNotice && <p role="status" className="mt-2 text-sm text-[#d7eddd]">{balanceNotice}</p>}
            {accountCount > 0 && onOpenAccounts && (
              <button type="button" onClick={onOpenAccounts}
                className="-mb-3 inline-flex min-h-11 items-center gap-0.5 self-start rounded text-[13px] font-medium text-[#d7eddd] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                Em {accountCount} {accountCount === 1 ? 'conta' : 'contas'}
                <ChevronRight className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>

          {/* Resumo do mês escolhido: lado a lado quando há espaço, depois do caixa no celular. */}
          <div data-testid="hoje-resumo-mensal" className="min-w-0 flex-[2_1_23rem] border-t border-white/20 pt-4 lg:border-l lg:border-t-0 lg:py-1 lg:pl-6">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <h2 className="text-[13px] font-semibold text-[#e1f6e9]">{monthLabel}</h2>
              {/* Retenção do mês escolhido: fica no resumo do mês, não no saldo de hoje. */}
              {hasScore && !monthlyTotalsStatus && savingsBadge && (
                // Fundo claro fixo sobre o cartão verde: cores escuras fixas para ler bem no tema claro e no escuro.
                <span data-tone={savingsBadge.tone} className={`inline-flex items-center gap-1 rounded-full bg-[#f5fff7] px-2.5 py-0.5 text-[12px] font-semibold ${savingsBadge.tone === 'up' ? 'text-[#05603a]' : 'text-[#b42318]'}`}>
                  {savingsBadge.tone === 'up' ? <TrendingUp className="w-3.5 h-3.5" aria-hidden="true" /> : <TrendingDown className="w-3.5 h-3.5" aria-hidden="true" />}
                  {savingsBadge.text}
                </span>
              )}
            </div>
            {monthlyTotalsStatus && (
              <p role="status" className="mt-1 text-sm text-[#d7eddd]">
                {monthlyTotalsStatus === 'partial'
                  ? 'Totais do mês parciais com base nas transações carregadas.'
                  : 'Totais do mês indisponíveis.'}
              </p>
            )}
            <div className={`mt-2 grid gap-x-4 gap-y-3 grid-cols-2 ${showInvestido ? 'sm:grid-cols-3' : ''}`}>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[12px] font-medium text-[#d7eddd]">
                  <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                  Entradas
                </p>
                <p className="mt-0.5 text-[clamp(14px,4.6vw,18px)] sm:text-xl font-semibold font-mono tabular-nums text-[#f5fff7] [overflow-wrap:anywhere]">
                  {monthlyTotalsStatus === 'unavailable' ? '—' : formatCurrency(receitas)}
                </p>
              </div>
              <div className="min-w-0">
                <p className="flex items-center gap-1 text-[12px] font-medium text-[#d7eddd]">
                  <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                  Saídas
                </p>
                <p className="mt-0.5 text-[clamp(14px,4.6vw,18px)] sm:text-xl font-semibold font-mono tabular-nums text-[#f5fff7] [overflow-wrap:anywhere]">
                  {monthlyTotalsStatus === 'unavailable' ? '—' : formatCurrency(despesas)}
                </p>
              </div>
              {showInvestido && (
                <div className="col-span-2 sm:col-span-1 min-w-0" title="Aplicações menos resgates: não contam como entrada nem saída">
                  <p className="text-[12px] font-medium text-[#d7eddd]">Investido (Mês)</p>
                  <p className="mt-0.5 text-[clamp(14px,4.6vw,18px)] sm:text-xl font-semibold font-mono tabular-nums text-[#f5fff7] [overflow-wrap:anywhere]">
                    {formatCurrency(investido)}
                  </p>
                  <p className="text-xs text-[#d7eddd]">Fora de entradas e saídas</p>
                </div>
              )}
            </div>
          </div>

        </div>

        <div className="mt-auto flex flex-col gap-3 border-t border-white/20 pt-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="min-w-0 space-y-1 text-sm">
            {/* Saúde financeira em uma linha; tendência e detalhes ficam na página Saúde. */}
            <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
              <span className="text-[12px] font-semibold text-[#d7eddd]">
                {otherMonth && periodLabel ? `Saúde financeira de ${periodLabel}:` : 'Saúde financeira:'}
              </span>
              {hasScore ? (
                <span className="inline-flex items-center gap-1.5 text-[#f5fff7]">
                  <span className="font-mono font-semibold">{score}/100</span>
                  {status && (
                    <>
                      <span aria-hidden="true">·</span>
                      <StatusIcon className="w-3.5 h-3.5" />
                      <span className="lowercase first-letter:uppercase">{status}</span>
                    </>
                  )}
                  {onOpenHealth && (
                    <button type="button" onClick={onOpenHealth} aria-label="Ver detalhes da saúde financeira"
                      className="-my-3 grid min-h-11 min-w-11 place-items-center rounded text-[#d7eddd] hover:text-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-white">
                      <ChevronRight className="h-4 w-4" aria-hidden="true" />
                    </button>
                  )}
                </span>
              ) : (
                <span className="text-[#e1f6e9]">
                  <span className="font-mono font-semibold" aria-label={`Score de saúde financeira: ${scorePlaceholderLabel}`}>{scoreLoading ? '…' : '—'}</span>
                  {' '}{scorePlaceholder}
                </span>
              )}
            </p>
            {/* A orientação só aparece quando há algo a fazer; com o mês em ordem, a nota basta. */}
            {hasScore ? needsAction && (
              <p>
                <span className="mr-2 text-[12px] font-semibold text-[#d7eddd]">Situação:</span>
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
            className="inline-flex min-h-[44px] max-w-full items-center justify-center gap-2 rounded-[10px] bg-[#f5fff7] px-4 text-sm font-semibold text-[#07543e] transition-colors hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
          >
            <ArrowRightLeft className="h-4 w-4" aria-hidden="true" />
            Nova Movimentação
          </button>
        </div>
      </div>
    </motion.section>
  );
}
