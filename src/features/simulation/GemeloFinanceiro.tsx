import { useEffect, useState, useMemo, useCallback } from 'react';
import { motion } from 'framer-motion';
import {
  ComposedChart, Area, Line, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, ReferenceLine,
} from 'recharts';
import {
  Loader2, Dna, TrendingUp, TrendingDown, AlertTriangle,
  ShieldCheck, RefreshCw, Info, GitCompare,
  Scissors, PiggyBank, ArrowUpRight, ArrowDownRight,
} from 'lucide-react';
import CountUp from 'react-countup';

import MonteCarloWorker from './workers/monteCarloWorker?worker';
import type { MonteCarloRequest } from './workers/monteCarloWorker';
import AnnualExpenseCalendar from './AnnualExpenseCalendar';
import { useGemeloData, type GemeloDNA } from './useGemeloData';
import { usePrivacy } from '../../contexts/PrivacyContext';
import { useNavigation } from '../../contexts/NavigationContext';
import type {
  Transaction, RecurringTask, CreditCardWithMetrics,
} from '../../shared/types/transaction';
import type { Debt } from '../../hooks/useDebts';
import { buildSimulationHistory, INVALID_SIMULATION_DATE_NOTICE, INVALID_SIMULATION_HISTORY_NOTICE, localMonthKey, type SimulationHistoryStats } from './simulationHistory';
import type { Centavos } from '../../shared/types/money';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { ModuleHeader, moduleCard } from '../../shared/components/ui/ModuleLayout';
import MobileDisclosure from '../../shared/components/ui/MobileDisclosure';

interface RechartsTooltipPayloadEntry {
  dataKey?: string | number | ((obj: unknown) => unknown);
  name?: string | number;
  value?: number | string | readonly (string | number)[];
  color?: string;
  payload?: unknown;
}
interface RechartsTooltipProps {
  active?: boolean;
  label?: string | number;
  payload?: ReadonlyArray<RechartsTooltipPayloadEntry>;
}

interface MonteCarloResult {
  success:                    boolean;
  error?:                     string;
  probabilidadeSobrevivencia: number;
  p10Final:                   number;
  p50Final:                   number;
  p90Final:                   number;
  chartData: Array<{
    month:      number;
    p10:        number;
    p50:        number;
    p90:        number;
    coneBase:   number;
    coneHeight: number;
  }>;
}

interface ChartDataPoint {
  label:      string;
  p10:        number;
  p50:        number;
  p90:        number;
  coneBase:   number;
  coneHeight: number;
}

interface Props {
  uid: string;
  recurringTasks: RecurringTask[];
  debts: Debt[];
  creditCards: CreditCardWithMetrics[];
  transactions: Transaction[];
  startingBalanceCents: Centavos | null;
  /** Somente caixa confirmado, que exclui compras no cartão antes do pagamento. */
  confirmedCashBasis?: boolean;
  commitmentCoverage: 'loading' | 'unavailable' | 'complete';
  historyCoverage: 'loading' | 'partial' | 'filtered' | 'unavailable' | 'complete';
}

const MONTH_NAMES = ['Jan','Fev','Mar','Abr','Mai','Jun','Jul','Ago','Set','Out','Nov','Dez'] as const;
const DEFAULTS = { inflacao: 5, corteDespesas: 0, aumentoSalario: 0, meses: 24 };

const PRESETS = [
  { label: 'Trocar de Emprego',   icon: TrendingUp, aumentoSalario: 25, corteDespesas: 0  },
  { label: 'Reduzir Gastos', icon: Scissors,   aumentoSalario: 0,  corteDespesas: 20 },
  { label: 'Modo Poupança',       icon: PiggyBank,  aumentoSalario: 0,  corteDespesas: 30 },
] as const;

const fmtBRL = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL', maximumFractionDigits: 0 });

const fmtIncomeCents = (cents: number) =>
  (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

const fmtBRLShort = (val: number): string => {
  const abs = Math.abs(val);
  if (abs >= 1_000_000) return `${(val / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000)     return `${(val / 1_000).toFixed(0)}K`;
  return String(val);
};

interface MacroSliderProps {
  label:    string;
  value:    number;
  min:      number;
  max:      number;
  step?:    number;
  unit:     string;
  hint?:    string;
  onChange: (v: number) => void;
}
function MacroSlider({ label, value, min, max, step = 1, unit, hint, onChange }: MacroSliderProps) {
  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-xs font-semibold text-quantum-fg flex items-center gap-1.5">
          {label}
          {hint && <span title={hint}><Info className="w-3 h-3 text-quantum-fgMuted cursor-help" /></span>}
        </span>
        <span className="text-xs font-mono font-semibold text-quantum-accent tabular-nums">{value}{unit}</span>
      </div>
      <input
        type="range" aria-label={label} aria-valuetext={`${value}${unit}`} min={min} max={max} step={step} value={value}
        onChange={e => onChange(Number(e.target.value))}
        className="w-full h-2 appearance-none rounded-full bg-quantum-border cursor-pointer
                   [&::-webkit-slider-thumb]:appearance-none
                   [&::-webkit-slider-thumb]:w-7 [&::-webkit-slider-thumb]:h-7 sm:[&::-webkit-slider-thumb]:w-4 sm:[&::-webkit-slider-thumb]:h-4
                   [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-quantum-accent
                  
                   [&::-webkit-slider-thumb]:cursor-pointer"
      />
      <div className="flex justify-between text-xs text-quantum-fgMuted">
        <span>{min}{unit}</span><span>{max}{unit}</span>
      </div>
    </div>
  );
}

interface ChartTooltipProps extends RechartsTooltipProps {
  isPrivacyMode: boolean;
}
function ChartTooltip({ active, payload, label, isPrivacyMode }: ChartTooltipProps) {
  if (!active || !payload?.length) return null;
  const mask = '•••••';
  const p10  = payload.find((p) => p.dataKey === 'p10')?.value as number | undefined;
  const p50  = payload.find((p) => p.dataKey === 'p50')?.value as number | undefined;
  const p90  = payload.find((p) => p.dataKey === 'p90')?.value as number | undefined;

  return (
    <div className="bg-quantum-card/95 border border-white/15 backdrop-blur-xl rounded-xl px-4 py-3 shadow-2xl text-xs">
      <p className="font-semibold text-quantum-fg mb-2">{label as string}</p>
      <div className="space-y-1.5">
        {[
          { color: 'bg-quantum-accent',   label: 'Otimista:',   val: p90, cls: 'text-quantum-accent'   },
          { color: 'bg-yellow-400', label: 'Provável:',   val: p50, cls: 'text-yellow-400' },
          { color: 'bg-rose-400',   label: 'Pessimista:', val: p10, cls: 'text-rose-400'   },
        ].map(({ color, label: lbl, val, cls }) => (
          <div key={lbl} className="flex items-center gap-2">
            <div className={`w-2 h-2 rounded-full ${color}`} />
            <span className="text-quantum-fgMuted">{lbl}</span>
            <span className={`font-mono font-semibold ml-auto pl-3 ${cls}`}>
              {isPrivacyMode ? mask : val !== null && val !== undefined ? fmtBRLShort(val) : '—'}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

interface DnaCardProps {
  label:  string;
  value:  number;
  sign:   '+' | '-' | '=';
  accent: string;
  isPrivacyMode: boolean;
  Icon?:  typeof TrendingUp;
}
function DnaCell({ label, value, sign, accent, isPrivacyMode, Icon }: DnaCardProps) {
  const prefix = sign === '=' ? '' : sign === '+' ? '+' : '−';
  return (
    <div className="bg-quantum-card/60 border border-quantum-border rounded-xl px-4 py-3">
      <div className="flex items-center gap-1.5 mb-1">
        {Icon && <Icon className={`w-3.5 h-3.5 ${accent}`} />}
        <span className="text-xs font-semibold text-quantum-fgMuted">{label}</span>
      </div>
      <p className={`text-sm font-semibold font-mono ${accent}`}>
        {isPrivacyMode ? '•••••' : `${prefix}${fmtBRL(value)}`}
      </p>
    </div>
  );
}

const HISTORY_NOTICES = {
  loading: 'Carregando histórico para simular…',
  partial: 'Simulação pausada. Ainda faltam lançamentos no histórico.',
  filtered: 'Simulação pausada. Remova os filtros em Movimentações.',
  unavailable: 'Simulação indisponível. O histórico não pôde ser carregado.',
} as const;

export default function GemeloFinanceiro(props: Props) {
  const { historyCoverage, startingBalanceCents, commitmentCoverage, transactions } = props;
  const ready = historyCoverage === 'complete' && startingBalanceCents !== null && commitmentCoverage === 'complete';
  const currentMonthKey = localMonthKey();
  const history = useMemo(
    () => ready ? buildSimulationHistory(transactions, currentMonthKey) : null,
    [ready, transactions, currentMonthKey],
  );
  if (history && history.status !== 'unavailable' && startingBalanceCents !== null) {
    return <GemeloFinanceiroComHistorico key={props.uid} {...props} startingBalanceCents={startingBalanceCents} histStats={history.stats} />;
  }

  const notice = history?.status === 'unavailable'
    ? (history.reason === 'date' ? INVALID_SIMULATION_DATE_NOTICE : INVALID_SIMULATION_HISTORY_NOTICE)
    : historyCoverage !== 'complete' ? HISTORY_NOTICES[historyCoverage]
    : startingBalanceCents === null ? 'Saldo de partida indisponível. A simulação volta quando o saldo atual for carregado.'
      : commitmentCoverage === 'loading' ? 'Carregando compromissos para simular…'
        : 'Simulação pausada. Não foi possível confirmar os compromissos (recorrências, dívidas e cartões).';

  // Desmontar o simulador invalida o worker e resultados do recorte anterior.
  return (
    <section className="quantum-page-workspace max-w-[1800px] mx-auto px-4 md:px-6 py-8 space-y-4">
      <h1 className="text-xl font-semibold text-quantum-fg">Gêmeo Financeiro</h1>
      <p role="status" className="text-sm text-quantum-fgMuted">{notice}</p>
    </section>
  );
}

function GemeloFinanceiroComHistorico({
  recurringTasks, debts, creditCards, transactions, startingBalanceCents, histStats, confirmedCashBasis = false,
}: Props & { startingBalanceCents: Centavos; histStats: SimulationHistoryStats | null }) {
  const dna = useGemeloData({
    recurringTasks,
    debts,
    creditCards,
    transactions,
    historicalIncomeCents:  (histStats?.receitaTotalCents ?? 0) as Centavos,
    historicalExpenseCents: (histStats?.despesaTotalCents ?? 0) as Centavos,
    confirmedCashBasis,
  });

  // O saldo legado já desconta compras registradas, inclusive parcelas
  // futuras. Não iniciar outro fluxo de pagamento sobre uma base não conciliada.
  // Desmontar o motor impede resultados antigos e cancela o worker/debounce.
  if (dna.hasUnverifiedPaymentDates) {
    return (
      <div
        role="status"
        className="glass-panel p-8 text-center space-y-2"
      >
        <p className="font-semibold text-quantum-fg">Simulação pausada: pagamento de fatura com data futura ou inválida.</p>
        <p className="text-sm text-quantum-fgMuted">
          Confira a data do lançamento. Sem essa conferência, o Gêmeo pode omitir ou contar duas vezes uma saída.
        </p>
      </div>
    );
  }

  if (!confirmedCashBasis && dna.cardInvoicePayments.length > 0) {
    return (
      <section className="quantum-page-workspace max-w-[1800px] mx-auto px-4 md:px-6 py-8 space-y-4">
        <h1 className="text-xl font-semibold text-quantum-fg">Gêmeo Financeiro</h1>
        <p role="status" className="text-sm text-quantum-fgMuted">
          Simulação pausada. O saldo legado pode já descontar parcelas futuras de cartão.
          É necessário confirmar uma base de caixa conciliada para evitar dupla contagem.
        </p>
      </section>
    );
  }

  return <GemeloFinanceiroSimulation dna={dna} saldoCents={startingBalanceCents}
    histStats={histStats} confirmedCashBasis={confirmedCashBasis} recurringTasks={recurringTasks} />;
}

function GemeloFinanceiroSimulation({
  dna, saldoCents, histStats, confirmedCashBasis, recurringTasks,
}: { dna: GemeloDNA; saldoCents: Centavos; histStats: SimulationHistoryStats | null; confirmedCashBasis: boolean; recurringTasks: RecurringTask[] }) {
  const { isPrivacyMode }             = usePrivacy();
  const { setCurrentPage } = useNavigation();
  const annualExpenses = !isPrivacyMode && <AnnualExpenseCalendar tasks={recurringTasks} />;

  const [inflacao,       setInflacao]       = useState(DEFAULTS.inflacao);
  const [corteDespesas,  setCorteDespesas]  = useState(DEFAULTS.corteDespesas);
  const [aumentoSalario, setAumentoSalario] = useState(DEFAULTS.aumentoSalario);
  const [meses,          setMeses]          = useState(DEFAULTS.meses);

  const [revision, setRevision] = useState(0);

  // Compromissos reais (recorrentes, dívidas, parcelas de cartão) bastam para
  // simular, mesmo sem transações; o histórico entra só como fallback.
  const hasCommitments = dna.fixedIncomeCents > 0
    || dna.fixedExpensesCents > 0
    || dna.debtPaymentsCents > 0
    || dna.cardInvoicePayments.length > 0;
  const canSimulate = histStats !== null || hasCommitments;
  const legacyCardNotice = !confirmedCashBasis && (dna.nearTermCardInvoicesCents > 0 || dna.cardInvoicePayments.length > 0);
  const closedCardNotice = dna.hasUnverifiedClosedInvoices;

  const workerInputs = useMemo(() => {
    if (!canSimulate) return null;
    const receitaMensalCents = dna.fixedIncomeCents > 0
      ? dna.fixedIncomeCents
      : (histStats?.receitaMensalCents ?? 0);
    const despesaFixaCents   = dna.fixedExpensesCents + dna.debtPaymentsCents + dna.cardCommittedCents;
    const mediaVariavelCents = Math.max(
      dna.discretionaryCents,
      (histStats?.mediaVariavelCents ?? 0) - despesaFixaCents,
    );
    return {
      receitaMensalCents,
      despesaFixaCents: dna.fixedExpensesCents,
      cardInvoicePayments: dna.cardInvoicePayments,
      debtPaymentTerms: dna.debtPaymentTerms,
      mediaVariavelCents: Math.max(0, mediaVariavelCents),
      desvioVariavelCents: histStats?.desvioVariavelCents ?? 0,
    };
  }, [canSimulate, dna, histStats]);

  // Compare the actual financial inputs, not the identity of upstream arrays.
  // The request object is also a generation token: A -> B -> A is a new run.
  const requestKey = workerInputs === null ? null : JSON.stringify({
    saldoCents,
    ...workerInputs,
    inflacaoBps: inflacao * 100,
    corteDespesasBps: corteDespesas * 100,
    aumentoSalarialBps: aumentoSalario * 100,
    meses,
    iteracoes: 1000,
  });
  const request = useMemo(() => requestKey === null ? null : {
    config: JSON.parse(requestKey) as MonteCarloRequest,
    revision,
  }, [requestKey, revision]);

  const [settled, setSettled] = useState<{
    request: NonNullable<typeof request>;
    result: MonteCarloResult | null;
  } | null>(null);

  // Invalidate synchronously on render, before effect cleanup or debounce.
  const current = request !== null && settled?.request === request ? settled : null;
  const result = current?.result ?? null;
  const isCalculating = request !== null && current === null;
  const simulationFailed = current !== null && current.result === null;

  useEffect(() => {
    if (request === null) return;
    let active = true;
    let worker: Worker | undefined;
    const stopWorker = () => {
      worker?.terminate();
      worker = undefined;
    };
    const finish = (value: MonteCarloResult | null) => {
      if (!active) return;
      active = false;
      stopWorker();
      setSettled({ request, result: value });
    };

    const timer = setTimeout(() => {
      try {
        worker = new MonteCarloWorker() as Worker;
        worker.onmessage = (event: MessageEvent<MonteCarloResult>) => {
          if (!active) return;
          if (event.data.success) finish(event.data);
          else {
            logSanitizedFirebaseError('simulation_run', event.data.error);
            finish(null);
          }
        };
        worker.onerror = (event: ErrorEvent) => {
          if (!active) return;
          logSanitizedFirebaseError('simulation_crash', event.message);
          finish(null);
        };
        worker.postMessage(request.config);
      } catch (error) {
        if (!active) return;
        logSanitizedFirebaseError('simulation_crash', error instanceof Error ? error.message : 'worker indisponível');
        finish(null);
      }
    }, 350);

    return () => {
      active = false;
      clearTimeout(timer);
      stopWorker();
    };
  }, [request]);

  const runSimulation = useCallback(() => setRevision(value => value + 1), []);

  const applyPreset = useCallback((preset: typeof PRESETS[number]) => {
    setAumentoSalario(preset.aumentoSalario);
    setCorteDespesas(preset.corteDespesas);
  }, []);

  const chartData = useMemo<ChartDataPoint[]>(() => {
    if (!result?.chartData) return [];
    // A projeção parte do saldo de hoje, independentemente do mês no cabeçalho.
    const today = new Date();
    return result.chartData.map(d => {
      const month = new Date(today.getFullYear(), today.getMonth() + d.month, 1);
      const label = d.month === 0
        ? 'Hoje'
        : `${MONTH_NAMES[month.getMonth()]}/${String(month.getFullYear()).slice(2)}`;
      return {
        label,
        p10:        Math.round(d.p10        / 100),
        p50:        Math.round(d.p50        / 100),
        p90:        Math.round(d.p90        / 100),
        coneBase:   Math.round(d.coneBase   / 100),
        coneHeight: Math.round(d.coneHeight / 100),
      };
    });
  }, [result]);

  const prob = result?.probabilidadeSobrevivencia ?? null;
  const probColor = prob === null
    ? { text: 'text-quantum-fgMuted', glow: 'transparent', label: '–' }
    : prob >= 80 ? { text: 'text-quantum-accent',   glow: 'rgba(0,230,138,0.5)',  label: 'Excelente'   }
    : prob >= 60 ? { text: 'text-yellow-400', glow: 'rgba(255,184,0,0.5)',  label: 'Moderado'    }
    : prob >= 40 ? { text: 'text-orange-400', glow: 'rgba(255,100,0,0.5)',  label: 'Em Risco'    }
    :              { text: 'text-rose-400',   glow: 'rgba(255,71,87,0.5)',  label: 'Crítico'     };

  const ProbIcon = prob === null ? Dna : prob >= 60 ? ShieldCheck : AlertTriangle;

  const netPositive = dna.netMonthlyCents >= 0;
  const plural = (n: number, um: string, varios: string) => `${n} ${n === 1 ? um : varios}`;
  const sourcesLabel = [
    plural(dna.sources.recurringCount, 'recorrente', 'recorrentes'),
    plural(dna.sources.activeDebtCount, 'dívida', 'dívidas'),
    plural(dna.sources.cardCount, 'cartão', 'cartões'),
  ].join(' · ');

  if (!canSimulate) {
    return (
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: 'spring', stiffness: 300, damping: 28 }}
        className="quantum-page-workspace max-w-[1800px] mx-auto px-4 md:px-6 py-8 space-y-6"
      >
        <ModuleHeader icon={Dna} title="Gêmeo Financeiro" subtitle="Como seu saldo pode evoluir com seus compromissos reais" />
        <div
          role="status"
          className={`${moduleCard} p-10 flex flex-col items-center text-center gap-4`}
        >
          <Info className="w-8 h-8 text-quantum-fgMuted" />
          <p className="text-sm font-semibold text-quantum-fg">Dados insuficientes para simular</p>
          <p className="text-xs text-quantum-fgMuted max-w-md">
            Para simular, é preciso ter lançamentos de um mês encerrado ou compromissos confirmados.
          </p>
          {legacyCardNotice && <p className="text-xs text-quantum-fgMuted">Faturas atuais e fechadas não integram esta programação: o saldo legado pode já descontar compras no cartão.</p>}
          {closedCardNotice && <p className="text-xs text-quantum-fgMuted">Há faturas fechadas sem obrigação futura verificável. Confira os pagamentos no emissor.</p>}
          <button
            type="button"
            onClick={() => setCurrentPage('history')}
            className="px-4 py-2 bg-quantum-accent/10 hover:bg-quantum-accent/20 border border-quantum-accent/20 text-quantum-accent rounded-xl text-sm font-semibold transition-colors"
          >
            Ir para Movimentações
          </button>
        </div>
        {annualExpenses}
      </motion.div>
    );
  }

  return (
    <motion.div
      initial={{ opacity: 0, y: 20 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', stiffness: 300, damping: 28 }}
      className="quantum-page-workspace max-w-[1800px] mx-auto px-4 md:px-6 py-4 sm:py-8 space-y-4 sm:space-y-6"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <ModuleHeader icon={Dna} title="Gêmeo Financeiro" subtitle="Como seu saldo pode evoluir com seus compromissos reais" />
        <button
          onClick={runSimulation}
          disabled={isCalculating}
          className="flex items-center gap-2 px-4 py-2 bg-quantum-accent/10 hover:bg-quantum-accent/20 border border-quantum-accent/20 text-quantum-accent rounded-xl text-sm font-semibold transition-colors disabled:opacity-50"
        >
          {isCalculating ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />}
          {isCalculating ? 'Calculando…' : 'Calcular de novo'}
        </button>
      </div>

      <p className="text-sm text-quantum-fgMuted">
        Esta é uma projeção futura de cenários, não o valor disponível para gastar hoje.{' '}
        <button type="button" className="underline text-quantum-accent" onClick={() => setCurrentPage('dashboard')}>
          Consultar estimativa em Hoje
        </button>
      </p>

      {(legacyCardNotice || closedCardNotice) && (
        <div className="space-y-1 rounded-xl border border-quantum-border px-4 py-3 text-xs text-quantum-fgMuted">
          {legacyCardNotice && <p>As faturas atuais e fechadas ficam fora desta projeção: o saldo de hoje pode já descontar compras no cartão.</p>}
          {closedCardNotice && <p>Há faturas fechadas sem vencimento futuro confirmado. Saldos locais vencidos não confirmam inadimplência; confira os pagamentos no emissor.</p>}
        </div>
      )}

      <div className="flex flex-col xl:flex-row gap-5">
        {/* Main area */}
        <div className="flex-1 space-y-4 min-w-0">
          <div className={`${moduleCard} p-4 sm:p-6`}>
            <div className="flex flex-col sm:flex-row items-start sm:items-center gap-4 sm:gap-6">
              <div className="flex items-center gap-5">
                <motion.div
                  animate={{ boxShadow: prob !== null ? [`0 0 20px ${probColor.glow}`, `0 0 40px ${probColor.glow}`, `0 0 20px ${probColor.glow}`] : 'none' }}
                  transition={{ repeat: Infinity, duration: 2.5 }}
                  className={`hidden sm:block p-4 rounded-xl bg-quantum-card/60 border border-quantum-border ${probColor.text}`}
                >
                  <ProbIcon className="w-8 h-8" />
                </motion.div>
                <div>
                  <p className="text-xs font-semibold text-quantum-fgMuted mb-1">Chance de não ficar no vermelho</p>
                  <p className="text-xs text-quantum-fgMuted mb-1">Cenários em que o saldo não fica negativo hoje nem no fim de cada mês. Não mede faltas dentro do mês.</p>
                    {isCalculating ? (
                      <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <Loader2 className={`w-12 h-12 animate-spin ${probColor.text}`} />
                      </motion.div>
                    ) : (
                      <motion.div key={prob} initial={{ opacity: 0, scale: 0.8 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: 'spring', stiffness: 350, damping: 25 }} className="flex items-baseline gap-2">
                        <span className={`text-5xl sm:text-6xl font-semibold font-mono tabular-nums ${probColor.text}`} style={{ textShadow: `0 0 30px ${probColor.glow}` }}>
                          {prob !== null ? <CountUp end={prob} duration={1.2} suffix="%" /> : '–'}
                        </span>
                        <span className={`text-lg font-semibold ${probColor.text} opacity-70`}>{probColor.label}</span>
                      </motion.div>
                    )}
                </div>
              </div>

              <div className="flex w-full flex-col gap-2 sm:ml-auto sm:w-auto sm:flex-row sm:flex-wrap sm:gap-3">
                {([
                  { label: 'Pessimista', value: result?.p10Final, color: 'text-rose-400',   border: 'border-rose-500/20',   icon: TrendingDown },
                  { label: 'Provável',   value: result?.p50Final, color: 'text-yellow-400', border: 'border-yellow-500/20', icon: TrendingUp   },
                  { label: 'Otimista',   value: result?.p90Final, color: 'text-quantum-accent',   border: 'border-quantum-accent/20',   icon: TrendingUp   },
                ] as const).map(({ label, value, color, border, icon: Icon }) => (
                  <div key={label} className={`bg-quantum-card/60 border ${border} flex items-center justify-between gap-3 rounded-xl px-3 py-2 sm:block sm:px-4 sm:py-3 sm:min-w-[130px]`}>
                    <div className="flex items-center gap-1.5 sm:mb-1">
                      <Icon className={`w-3.5 h-3.5 ${color}`} />
                      <span className="text-xs font-semibold text-quantum-fgMuted">{label}</span>
                    </div>
                    <p className={`text-sm font-semibold font-mono ${color}`}>
                      {isCalculating ? '…' : value === null || value === undefined ? '–' : isPrivacyMode ? '•••••' : fmtBRL(value)}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className={`${moduleCard} p-4 sm:p-6`}>
            <div className="flex items-center justify-between mb-3 sm:mb-5">
              <div>
                <h3 className="text-sm font-semibold text-quantum-fg">Faixa de saldos possíveis</h3>
                <p className="text-xs text-quantum-fgMuted">Próximos {meses} meses, do cenário pessimista ao otimista</p>
              </div>
              <div className="hidden sm:flex items-center gap-4 text-xs text-quantum-fgMuted">
                {([
                  { color: 'bg-quantum-accent',   label: 'Otimista'   },
                  { color: 'bg-yellow-400', label: 'Provável'   },
                  { color: 'bg-rose-400',   label: 'Pessimista' },
                ] as const).map(({ color, label }) => (
                  <div key={label} className="flex items-center gap-1.5">
                    <div className={`w-3 h-1.5 rounded-full ${color}`} />
                    <span>{label}</span>
                  </div>
                ))}
              </div>
            </div>
              {simulationFailed ? (
                <p role="status" className="h-56 sm:h-72 flex items-center justify-center text-sm text-quantum-fgMuted">Simulação indisponível. Toque em Calcular de novo para tentar outra vez.</p>
              ) : isCalculating || chartData.length === 0 ? (
                <motion.div key="chart-loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="h-56 sm:h-72 flex flex-col items-center justify-center gap-3 text-quantum-fgMuted">
                  <Loader2 className="w-8 h-8 animate-spin text-quantum-accent" />
                  <span className="text-xs animate-pulse">Calculando 1.000 cenários…</span>
                </motion.div>
              ) : (
                <motion.div key="chart-ready" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }} className="h-56 sm:h-72">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart data={chartData} margin={{ top: 5, right: 10, left: 10, bottom: 5 }}>
                      <defs>
                        <linearGradient id="gemeloConeGradient" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%"   stopColor="rgba(148,163,184,0.15)" />
                          <stop offset="100%" stopColor="rgba(148,163,184,0.03)" />
                        </linearGradient>
                      </defs>
                      <CartesianGrid strokeDasharray="2 4" stroke="rgba(255,255,255,0.04)" />
                      <XAxis dataKey="label" tick={{ fill: '#475569', fontSize: 10, fontFamily: 'monospace' }} axisLine={false} tickLine={false} interval="preserveStartEnd" />
                      <YAxis
                        tickFormatter={isPrivacyMode ? () => '••••' : (v: number) => fmtBRLShort(v)}
                        tick={{ fill: '#475569', fontSize: 10, fontFamily: 'monospace' }}
                        axisLine={false} tickLine={false} width={55}
                      />
                      <ReferenceLine y={0} stroke="rgba(255,71,87,0.3)" strokeDasharray="4 4" strokeWidth={1} />
                      <Area type="monotone" dataKey="coneBase"   stackId="cone" fill="transparent"                stroke="none" legendType="none" isAnimationActive={false} />
                      <Area type="monotone" dataKey="coneHeight" stackId="cone" fill="url(#gemeloConeGradient)"   stroke="none" legendType="none" isAnimationActive={false} />
                      <Line type="monotone" dataKey="p90" stroke="#22d3ee" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive animationDuration={800} />
                      <Line type="monotone" dataKey="p50" stroke="#facc15" strokeWidth={2.5}                  dot={false} isAnimationActive animationDuration={900} />
                      <Line type="monotone" dataKey="p10" stroke="#fb7185" strokeWidth={1.5} strokeDasharray="4 3" dot={false} isAnimationActive animationDuration={800} />
                      <Tooltip
                        content={(props) => <ChartTooltip {...props} isPrivacyMode={isPrivacyMode} />}
                        cursor={{ stroke: 'rgba(255,255,255,0.1)', strokeWidth: 1 }}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </motion.div>
              )}
          </div>

          <p className="text-xs text-quantum-fgMuted text-center px-4 leading-relaxed">
            São 1.000 cenários simulados a partir dos seus compromissos (recorrentes, dívidas e parcelas de cartão).
            De cada 10, 1 termina abaixo do pessimista e 1 acima do otimista. Não é recomendação financeira.
          </p>
        </div>

        {/* Seção 2 — Ajustes + Presets */}
        <div className="xl:w-72 shrink-0 space-y-4">
          <div className={`${moduleCard} p-4 sm:p-5`}>
            <MobileDisclosure
              title="Ajustes de cenário"
              headingLevel="h3"
              summary={`Inflação ${inflacao}% · corte ${corteDespesas}% · aumento ${aumentoSalario}% · ${meses} meses`}
              icon={<GitCompare className="w-4 h-4 shrink-0 text-quantum-accent" />}
            >
            <div className="space-y-5">
            <MacroSlider label="Inflação Anual"    value={inflacao}       min={0} max={20} unit="%"      hint="Ajusta gastos recorrentes e variáveis, sem reajustar parcelas de dívidas ou faturas já projetadas" onChange={setInflacao} />
            <MacroSlider label="Corte de Despesas" value={corteDespesas}  min={0} max={40} unit="%"      hint="Reduz gastos recorrentes e variáveis, sem reduzir parcelas de dívidas ou faturas já projetadas" onChange={setCorteDespesas} />
            <MacroSlider label="Aumento Salarial"  value={aumentoSalario} min={0} max={30} unit="%"      hint="Aumento aplicado à receita mensal" onChange={setAumentoSalario} />
            <MacroSlider label="Horizonte"         value={meses}          min={6} max={60} step={6} unit=" meses" hint="Número de meses simulados" onChange={setMeses} />
            <button
              onClick={() => { setInflacao(DEFAULTS.inflacao); setCorteDespesas(DEFAULTS.corteDespesas); setAumentoSalario(DEFAULTS.aumentoSalario); setMeses(DEFAULTS.meses); }}
              className="w-full py-2 text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg border border-quantum-border hover:border-quantum-border rounded-xl transition-colors"
            >
              Restaurar padrões
            </button>
            </div>
            </MobileDisclosure>
          </div>

          {/* Seção 3 — Cenários Rápidos */}
          <div className={`${moduleCard} p-4 sm:p-5 space-y-3`}>
            <h3 className="text-sm font-semibold text-quantum-fg">Cenários rápidos</h3>
            <div className="grid grid-cols-3 gap-2 xl:grid-cols-1">
            {PRESETS.map(preset => {
              const Icon = preset.icon;
              return (
                <button
                  key={preset.label}
                  onClick={() => applyPreset(preset)}
                  className="w-full min-h-[44px] flex flex-col items-center gap-1 px-2 py-2.5 text-center sm:flex-row sm:gap-3 sm:px-3 sm:text-left bg-quantum-card/60 hover:bg-quantum-accent/10 border border-quantum-border hover:border-quantum-accent/20 rounded-xl transition-colors group"
                >
                  <Icon className="w-4 h-4 text-quantum-accent transition-transform" />
                  <span className="text-xs font-semibold text-quantum-fg">{preset.label}</span>
                </button>
              );
            })}
            </div>
          </div>
        </div>
      </div>

      {/* Base mensal: de onde sai a projeção */}
      <div className={`${moduleCard} p-4 sm:p-6`}>
      <MobileDisclosure
        title="Sua base mensal"
        headingLevel="h3"
        summary="Renda, gastos, dívidas e cartões usados na conta"
        icon={<Dna className="w-4 h-4 shrink-0 text-quantum-accent" />}
        aside={<span className="text-xs font-mono text-quantum-fgMuted">{sourcesLabel}</span>}
      >
      <div className="space-y-4">
        <p className="text-xs text-quantum-fgMuted sm:hidden">{sourcesLabel}</p>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          <DnaCell label="Renda Fixa"       value={dna.fixedIncomeCents}   sign="+" accent="text-emerald-400" isPrivacyMode={isPrivacyMode} Icon={ArrowUpRight} />
          <DnaCell label="Gastos Fixos"     value={dna.fixedExpensesCents} sign="-" accent="text-red-400"     isPrivacyMode={isPrivacyMode} Icon={ArrowDownRight} />
          <DnaCell label="Parcelas de dívidas"    value={dna.debtPaymentsCents}  sign="-" accent="text-orange-400"  isPrivacyMode={isPrivacyMode} Icon={ArrowDownRight} />
          <DnaCell label="Cartão (média futura)" value={dna.cardCommittedCents} sign="-" accent="text-quantum-fgMuted" isPrivacyMode={isPrivacyMode} Icon={ArrowDownRight} />
          <div className="col-span-2 bg-quantum-card/60 border border-quantum-border rounded-xl px-4 py-3 flex flex-col justify-center">
            <span className="text-xs font-semibold text-quantum-fgMuted mb-1">Resultado por mês</span>
            <div className="flex items-center gap-2">
              <p className={`text-lg font-semibold font-mono ${netPositive ? 'text-emerald-400' : 'text-rose-400'}`}>
                {isPrivacyMode ? '•••••' : `= ${fmtBRL(dna.netMonthlyCents)}`}
              </p>
              {netPositive
                ? <TrendingUp className="w-4 h-4 text-emerald-400" />
                : <TrendingDown className="w-4 h-4 text-rose-400" />}
            </div>
          </div>
        </div>
        <div className="border-t border-quantum-border pt-3 space-y-2">
          <h4 className="text-xs font-semibold text-quantum-fg">Base de receita da projeção</h4>
          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs">
            <div>
              <dt className="text-quantum-fgMuted">Receita mensal usada (antes dos ajustes)</dt>
              <dd className="font-semibold text-quantum-fg" data-testid="gemelo-projected-income">
                {isPrivacyMode ? '•••••' : fmtIncomeCents(workerInputs?.receitaMensalCents ?? 0)}
              </dd>
            </div>
            <div>
              <dt className="text-quantum-fgMuted">Receita média de meses encerrados</dt>
              <dd className="font-semibold text-quantum-fg" data-testid="gemelo-historical-income">
                {histStats === null ? 'Sem histórico suficiente' : isPrivacyMode ? '•••••' : fmtIncomeCents(histStats.receitaMensalCents)}
              </dd>
            </div>
          </dl>
          {dna.cardInvoicePayments.length > 0 && (
            <p className="text-xs text-quantum-fgMuted">
              A média das faturas futuras é referência do resultado base e do residual histórico, não uma despesa permanente.
              A projeção distribui os saldos líquidos futuros pelo mês de vencimento, ou pelo mês de fechamento se o vencimento não estiver cadastrado.
            </p>
          )}
          {confirmedCashBasis && dna.nearTermCardInvoicesCents > 0 && (
            <p className="text-xs text-quantum-fgMuted">
              Faturas atuais e fechadas ainda a vencer, líquidas dos pagamentos vinculados:
              {' '}<strong data-testid="gemelo-near-term-card-invoices">{isPrivacyMode ? '•••••' : fmtIncomeCents(dna.nearTermCardInvoicesCents)}</strong>.
              Incluídas uma única vez na programação; valores a vencer neste mês entram no primeiro ponto futuro, sem modificar o saldo de hoje.
            </p>
          )}
          {dna.debtPaymentTerms.length > 0 && (
            <p className="text-xs text-quantum-fgMuted">
              As prestações estimadas das dívidas são projetadas a partir do próximo mês, apenas pelo número de parcelas restantes. O resultado mensal base é uma referência inicial, não uma despesa permanente nem um calendário exato de vencimentos.
            </p>
          )}
          <p className="text-xs text-quantum-fgMuted">
            O resultado base vem dos compromissos confirmados.
            {histStats
              ? ' As médias usadas na projeção consideram apenas meses encerrados.'
              : ' Sem lançamentos de meses encerrados, a projeção usa apenas os compromissos confirmados.'}
          </p>
          {dna.fixedIncomeCents > 0 && histStats !== null ? (
            <p className="text-xs text-quantum-fgMuted">
              A projeção usa somente a renda recorrente mensal cadastrada como receita.
              A média histórica não é somada, pois pode conter os mesmos recebimentos.
              Receitas complementares podem ficar de fora até ser possível distinguir as fontes.
            </p>
          ) : dna.fixedIncomeCents === 0 && histStats !== null ? (
            <p className="text-xs text-quantum-fgMuted">
              Sem renda recorrente mensal positiva cadastrada, a projeção usa a média histórica de receitas.
              Essa média é uma estimativa, não uma confirmação de recebimentos futuros.
            </p>
          ) : null}
        </div>
      </div>
      </MobileDisclosure>
      </div>

      {annualExpenses}
    </motion.div>
  );
}
