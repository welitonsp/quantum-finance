import { useState, useMemo, useCallback } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  BrainCircuit, AlertTriangle, TrendingDown, TrendingUp,
  Flame, ShieldAlert, Zap, RefreshCw, Loader2,
  CheckCircle, Target, BarChart3, type LucideIcon,
} from 'lucide-react';
import { FINANCIAL_CONTEXT_MAX_ROWS, GeminiService } from '../features/ai-chat/GeminiService';
import type { Transaction, ModuleBalances, RecurringTask } from '../shared/types/transaction';
import { budgetFlowCents, budgetFlowDirection, isExpense } from '../utils/transactionUtils';
import { computeAnomalies, type AnomalyResult } from '../lib/insightsEngine';
import { formatBRL, fromCentavos, type Centavos } from '../shared/types/money';
import { computeBurnRate, localToday, type BurnRate } from '../lib/burnRate';
import { formatCurrency, formatPercent } from '../utils/formatters';
import { parseTxDate, todayLocalISO } from '../shared/lib/txDate';
import { repeatingTasks, summarizeRecurring } from '../lib/recurringSummary';

const COVERAGE_NOTICES = {
  loading: 'Carregando histórico financeiro. As análises ainda não estão disponíveis.',
  unavailable: 'Histórico financeiro indisponível. Recarregue a página para tentar novamente.',
  filtered: 'O histórico financeiro está filtrado. Remova os filtros em Movimentações para liberar as análises.',
  partial: 'Histórico financeiro incompleto. Carregue as movimentações restantes para liberar as análises.',
} as const;

type Coverage = 'complete' | keyof typeof COVERAGE_NOTICES;

interface Props {
  coverage: Coverage;
  recurringCoverage?: 'loading' | 'unavailable' | 'complete';
  recurringTasks?: readonly RecurringTask[];
  loadingMore?: boolean;
  onLoadMore?: () => Promise<void>;
  transactions?: Transaction[];
  allTransactions?: Transaction[];
  balances?: Partial<ModuleBalances>;
  currentMonth?: number;
  currentYear?: number;
}

interface CatTotal { cat: string; total: number }
interface BurnMetrics {
  despesasMes: number;
  receitasMes: number;
  ritmoDiario: number;
  projecaoFinal: number;
  saldoProjectado: number;
  diasRestantes: number;
  percentualMes: number;
  base: BurnRate['base'];
}

/**
 * Gastos por categoria, do maior para o menor. Lançamentos com data depois de
 * hoje (parcelas futuras do mês) ainda não aconteceram e ficam de fora.
 */
export function groupByCategory(transactions: Transaction[], now: Date = new Date()): CatTotal[] {
  const fimDeHoje = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1).getTime();
  const map: Record<string, number> = {};
  transactions.forEach(tx => {
    if (budgetFlowDirection(tx) !== 'expense') return;
    if (parseTxDate(tx.date).getTime() >= fimDeHoje) return;
    const cat = tx.category ?? 'Outros';
    // Em centavos, com o estorno do cartão abatendo.
    map[cat] = (map[cat] ?? 0) + budgetFlowCents(tx);
  });
  return Object.entries(map).filter(([, cents]) => cents > 0).sort((a, b) => b[1] - a[1])
    .map(([cat, cents]) => ({ cat, total: fromCentavos(cents) }));
}

function calcBurnMetrics(transactions: Transaction[], currentMonth: number, currentYear: number): BurnMetrics {
  // Motor puro em centavos (src/lib/burnRate.ts): sem desvio de fuso, sem
  // fatura/transferência/parcela futura e sem extrapolar os 2 primeiros dias.
  const r = computeBurnRate(transactions, currentMonth, currentYear, localToday());
  const dim = new Date(currentYear, currentMonth, 0).getDate();
  return {
    despesasMes:     fromCentavos(r.gastoAteHojeCents),
    receitasMes:     fromCentavos(r.receitasMesCents),
    ritmoDiario:     fromCentavos(r.ritmoDiarioCents),
    projecaoFinal:   fromCentavos(r.projecaoFimMesCents),
    saldoProjectado: fromCentavos(r.saldoProjetadoCents),
    diasRestantes:   r.diasRestantes,
    percentualMes:   Math.round(((dim - r.diasRestantes) / dim) * 100),
    base:            r.base,
  };
}

// ─── KPI Card ──────────────────────────────────────────────────────────────────
type KpiColor = 'green' | 'red' | 'gold' | 'purple';

const colorMap: Record<KpiColor, { text: string; bg: string; border: string; shadow: string }> = {
  green:  { text: 'text-quantum-accent',  bg: 'bg-quantum-accentDim',  border: 'border-quantum-accent/20',  shadow: 'rgba(0,230,138,0.15)'  },
  red:    { text: 'text-quantum-red',     bg: 'bg-quantum-redDim',     border: 'border-quantum-red/20',     shadow: 'rgba(255,71,87,0.15)'   },
  gold:   { text: 'text-quantum-gold',    bg: 'bg-quantum-goldDim',    border: 'border-quantum-gold/20',    shadow: 'rgba(255,184,0,0.15)'   },
  purple: { text: 'text-quantum-purple',  bg: 'bg-quantum-purpleDim',  border: 'border-quantum-purple/20', shadow: 'rgba(168,85,247,0.15)'  },
};

interface KpiCardProps {
  icon: LucideIcon;
  label: string;
  value: string;
  sub?: string;
  color: KpiColor;
  glow?: boolean;
}

function KpiCard({ icon: Icon, label, value, sub, color, glow }: KpiCardProps) {
  const c = colorMap[color];
  return (
    <motion.div
      initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }}
      className={`glass-card-quantum p-5 border ${c.border}`}
      style={{ boxShadow: `0 0 24px ${c.shadow}` }}
    >
      <div className="flex items-start justify-between mb-3">
        <div className={`p-2.5 rounded-xl ${c.bg} ${c.text}`}><Icon className="w-5 h-5" /></div>
      </div>
      <p className="text-xs text-quantum-fgMuted mb-1">{label}</p>
      <p className={`text-2xl font-semibold font-mono ${c.text}`} style={{ textShadow: glow ? `0 0 20px ${c.shadow}` : 'none' }}>{value}</p>
      {sub && <p className="text-xs text-quantum-fgMuted mt-1">{sub}</p>}
    </motion.div>
  );
}

// ─── Anomalies Panel ───────────────────────────────────────────────────────────
interface AnomaliesPanelProps { transactions: Transaction[]; currentMonth: number; currentYear: number }

function AnomaliesPanel({ transactions, currentMonth, currentYear }: AnomaliesPanelProps) {
  const anomalies = useMemo<AnomalyResult[] | null>(() => {
    const yyyymm = `${currentYear}-${String(currentMonth).padStart(2, '0')}`;
    const today = todayLocalISO();
    const spentIn = (month: string) => transactions.some(tx =>
      tx.date?.startsWith(month) && tx.date.slice(0, 10) <= today && budgetFlowDirection(tx) === 'expense');
    const previous = [1, 2, 3].map(i => todayLocalISO(new Date(currentYear, currentMonth - 1 - i, 1)).slice(0, 7));
    if (!spentIn(yyyymm) || !previous.every(spentIn)) return null;
    return computeAnomalies({ transactions, accounts: [], today, currentMonth: yyyymm }).filter(a => a.deltaPct > 0);
  }, [transactions, currentMonth, currentYear]);

  if (anomalies === null) {
    return <p className="text-sm text-quantum-fgMuted">Sem base suficiente: a comparação precisa de despesas no mês selecionado e nos três meses anteriores.</p>;
  }
  if (anomalies.length === 0) {
    return (
      <div className="flex items-center gap-3 p-4 bg-quantum-accentDim border border-quantum-accent/20 rounded-xl">
        <CheckCircle className="w-5 h-5 text-quantum-accent shrink-0" />
        <span className="text-sm text-quantum-fg">Nenhum aumento acima do limite de alerta para as categorias comparáveis.</span>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      {anomalies.map((a, i) => (
        <motion.div key={a.category} initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.06 }}
          className="flex items-center justify-between p-3.5 bg-quantum-redDim border border-quantum-red/20 rounded-xl">
          <div className="flex items-center gap-3">
            <AlertTriangle className="w-4 h-4 text-quantum-red shrink-0" />
            <div>
              <p className="text-sm font-semibold text-quantum-fg">{a.category}</p>
              <p className="text-xs text-quantum-fgMuted">Média: {formatBRL(a.avgCents)}</p>
            </div>
          </div>
          <div className="text-right">
            <p className="text-sm font-semibold text-quantum-red">{formatBRL(a.currentCents)}</p>
            <p className="text-xs text-quantum-red font-mono">+{formatBRL((a.currentCents - a.avgCents) as Centavos)}</p>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

// ─── Fixed Expenses Risk ───────────────────────────────────────────────────────
type FixedExpensesRiskProps = Pick<Props, 'recurringTasks' | 'recurringCoverage'> & {
  reportedIncome: number;
};

function FixedExpensesRisk({ recurringTasks, recurringCoverage, reportedIncome }: FixedExpensesRiskProps) {
  const summary = recurringCoverage === 'complete' && recurringTasks
    // Recorrências novas e legadas do Firebase podem não ter tipo.
    ? summarizeRecurring(repeatingTasks(recurringTasks.filter(task => isExpense(task.type ?? 'saida')), todayLocalISO()))
    : null;
  const fixed = summary ? fromCentavos(summary.despesaMensalCents) : null;
  const riskPct = fixed !== null && summary?.despesasAtivas && Number.isFinite(reportedIncome) && reportedIncome > 0
    ? (fixed / reportedIncome) * 100 : null;
  const status = riskPct === null ? null
    : riskPct < 35 ? { label: 'Baixo', badge: 'badge-quantum-green', text: 'text-quantum-accent', fill: 'var(--q-accent)' }
    : riskPct < 60 ? { label: 'Atenção', badge: 'badge-quantum-gold', text: 'text-quantum-gold', fill: 'var(--q-warning)' }
    : { label: 'Crítico', badge: 'badge-quantum-red', text: 'text-quantum-red', fill: 'var(--q-danger)' };
  const notice = recurringCoverage === 'loading' ? 'Carregando despesas recorrentes…'
    : !summary ? 'Despesas recorrentes indisponíveis.'
    : !summary.despesasAtivas ? 'Nenhuma despesa recorrente ativa cadastrada.'
    : riskPct === null ? 'Sem receita positiva registrada no mês selecionado para calcular o percentual.'
    : null;

  return (
    <section aria-label="Comprometimento com despesas fixas" className="glass-card-quantum p-5">
      <div className="flex items-center justify-between gap-2 mb-3">
        <div className="flex items-center gap-2">
          <ShieldAlert aria-hidden="true" className={`w-5 h-5 ${status?.text ?? 'text-quantum-fgMuted'}`} />
          <h4 className="text-sm font-semibold text-quantum-fg">Comprometimento com despesas fixas</h4>
        </div>
        {status && <span className={status.badge}>{status.label}</span>}
      </div>
      <p className="text-xs text-quantum-fgMuted mb-3">
        Recorrências ativas hoje, com as anuais divididas por 12, comparadas à receita registrada no mês selecionado.
        Não representa pagamentos realizados nem todas as obrigações.
      </p>
      {notice && <p role="status" className="text-sm text-quantum-fgMuted mb-3">{notice}</p>}
      {status && riskPct !== null && (
        <div className="mb-3">
          <div className="flex justify-between text-xs text-quantum-fgMuted mb-1.5">
            <span>Comprometimento estimado</span>
            <span className={`font-semibold ${status.text}`}>{formatPercent(riskPct)}</span>
          </div>
          <div className="progress-quantum" aria-hidden="true">
            <div className="h-full rounded-full" style={{ width: `${Math.min(riskPct, 100)}%`, background: status.fill }} />
          </div>
        </div>
      )}
      {fixed !== null && !!summary?.despesasAtivas && (
        <div className="grid grid-cols-2 gap-3 text-sm">
          <div className="bg-quantum-bgSecondary rounded-xl p-3">
            <p className="text-xs text-quantum-fgMuted mb-1">Equivalente mensal</p>
            <p className="font-semibold font-mono text-quantum-fg">{formatCurrency(fixed)}</p>
          </div>
          <div className="bg-quantum-bgSecondary rounded-xl p-3">
            <p className="text-xs text-quantum-fgMuted mb-1">Receita registrada no mês</p>
            <p className="font-semibold font-mono text-quantum-fg">{formatCurrency(reportedIncome)}</p>
          </div>
        </div>
      )}
    </section>
  );
}

// ─── Audit Report Panel ────────────────────────────────────────────────────────
interface AuditReportPanelProps {
  transactions: Transaction[];
  balances: Partial<ModuleBalances>;
  currentMonth: number;
  currentYear: number;
}

function AuditReportPanel({ transactions, balances, currentMonth, currentYear }: AuditReportPanelProps) {
  const [report,    setReport]    = useState('');
  const [loading,   setLoading]   = useState(false);
  const [generated, setGenerated] = useState(false);
  const blockedMessage = transactions.length === 0
    ? 'Não há lançamentos no recorte selecionado para gerar a auditoria.'
    : transactions.length > FINANCIAL_CONTEXT_MAX_ROWS
      ? `A auditoria aceita até ${FINANCIAL_CONTEXT_MAX_ROWS} lançamentos por recorte. Este tem ${transactions.length}; o relatório não será gerado com uma parte dos dados.`
      : null;

  const generateReport = useCallback(async () => {
    if (blockedMessage) return;
    setLoading(true);
    try {
      const text = await GeminiService.generateAuditReport({
        saldo:    balances?.geral?.saldo    ?? 0,
        entradas: balances?.geral?.receitas ?? 0,
        saidas:   balances?.geral?.despesas ?? 0,
        transactions, currentMonth, currentYear,
      });
      setReport(text); setGenerated(true);
    } catch {
      setReport('🚨 Falha ao gerar relatório. Verifique a chave da API Gemini.');
    } finally {
      setLoading(false);
    }
  }, [transactions, balances, currentMonth, currentYear, blockedMessage]);

  return (
    <div className="glass-card-quantum p-5">
      <div className="flex items-center justify-between mb-4">
        <div className="flex items-center gap-3">
          <div className="p-2 bg-quantum-purpleDim rounded-xl border border-quantum-purple/20">
            <BrainCircuit className="w-5 h-5 text-quantum-purple" />
          </div>
          <div>
            <h4 className="text-sm font-semibold text-quantum-fg">Auditoria Automática</h4>
            <p className="text-xs text-quantum-fgMuted">Relatório CFO gerado por Gemini AI</p>
          </div>
        </div>
        <button onClick={() => void generateReport()} disabled={loading || !!blockedMessage}
          className="flex items-center gap-2 px-3 py-2 bg-quantum-purpleDim border border-quantum-purple/30 text-quantum-purple rounded-xl text-xs font-semibold hover:bg-quantum-purple/20 transition-colors disabled:opacity-50">
          {loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
          {generated ? 'Regenerar' : 'Gerar Auditoria'}
        </button>
      </div>

      <AnimatePresence>
        {blockedMessage && <p role="status" className="text-sm text-quantum-fgMuted">{blockedMessage}</p>}
        {!blockedMessage && loading && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            className="flex flex-col items-center py-10 gap-3">
            <div className="relative">
              <BrainCircuit className="w-10 h-10 text-quantum-purple animate-pulse" />
              <div className="absolute inset-0 bg-quantum-purple/20 rounded-full blur-xl animate-ping" />
            </div>
            <p className="text-xs text-quantum-fgMuted animate-pulse">Auditando dados financeiros...</p>
          </motion.div>
        )}
        {!blockedMessage && !loading && report && (
          <motion.div initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }}
            className="prose prose-invert prose-sm max-w-none text-quantum-fg bg-quantum-bg/50 rounded-xl p-4 border border-quantum-border text-sm leading-relaxed whitespace-pre-wrap">
            {report}
          </motion.div>
        )}
        {!blockedMessage && !loading && !report && (
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }}
            className="flex flex-col items-center py-8 gap-3 text-center">
            <BarChart3 className="w-10 h-10 text-quantum-fgMuted" />
            <p className="text-sm text-quantum-fgMuted">Clique em "Gerar Auditoria" para analisar os lançamentos do recorte selecionado.</p>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

// ─── Page ─────────────────────────────────────────────────────────────────────
export default function QuantumAIPage({ coverage, loadingMore = false, onLoadMore, ...props }: Props) {
  return (
    <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3 }} className="space-y-6 relative z-10">
      <div>
        <h1 className="text-2xl font-semibold text-quantum-fg mb-1 flex items-center gap-3">
          <span className="p-2 bg-quantum-purpleDim rounded-xl border border-quantum-purple/20">
            <BrainCircuit className="w-6 h-6 text-quantum-purple" aria-hidden="true" />
          </span>
          Quantum AI
        </h1>
        <p className="text-sm text-quantum-fgMuted ml-14">Análises do período selecionado</p>
      </div>
      {coverage === 'complete' ? <QuantumAIAnalysis {...props} /> : (
        <section aria-label="Cobertura do histórico" className="glass-card-quantum space-y-3 p-5">
          <p role="status" className="text-sm text-quantum-fgMuted">{COVERAGE_NOTICES[coverage]}</p>
          {coverage === 'partial' && onLoadMore && (
            <button type="button" className="btn-quantum-secondary" onClick={() => void onLoadMore()} disabled={loadingMore}>
              {loadingMore ? 'Carregando movimentações…' : 'Carregar mais movimentações'}
            </button>
          )}
        </section>
      )}
    </motion.div>
  );
}

function QuantumAIAnalysis({
  transactions = [],
  allTransactions = [],
  balances = {},
  recurringTasks = [],
  recurringCoverage = 'unavailable',
  currentMonth,
  currentYear,
}: Omit<Props, 'coverage' | 'loadingMore' | 'onLoadMore'>) {
  const month = currentMonth ?? new Date().getMonth() + 1;
  const year  = currentYear  ?? new Date().getFullYear();

  const burn    = useMemo(() => calcBurnMetrics(allTransactions, month, year), [allTransactions, month, year]);
  const topCats = useMemo(() => groupByCategory(transactions).slice(0, 5), [transactions]);

  const burnColor  = burn.ritmoDiario === 0 ? 'green' : burn.saldoProjectado >= 0 ? 'gold' : 'red';
  const riscoColor = burn.projecaoFinal <= burn.receitasMes ? 'green' : 'red';

  return (
    <>
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={Flame}       label="Ritmo Diário"         value={formatCurrency(burn.ritmoDiario)}    sub={burn.base === 'historico' ? 'Média dos 3 meses anteriores' : burn.base === 'fechado' ? 'Mês encerrado' : `${burn.diasRestantes} dias restantes`}        color={burnColor  as KpiColor} glow />
        <KpiCard icon={TrendingDown} label="Projeção Fim do Mês" value={formatCurrency(burn.projecaoFinal)}  sub={`Gasto até hoje: ${formatCurrency(burn.despesasMes)}`}        color={riscoColor as KpiColor} glow />
        <KpiCard icon={Target}      label="Receitas do Mês"      value={formatCurrency(burn.receitasMes)}    sub="Total entradas"                                 color="green" />
        <KpiCard icon={burn.saldoProjectado >= 0 ? TrendingUp : TrendingDown}
          label="Saldo Projetado" value={formatCurrency(burn.saldoProjectado)}
          sub={burn.saldoProjectado >= 0 ? 'Zona Segura' : '⚠️ Zona de Perigo'}
          color={burn.saldoProjectado >= 0 ? 'green' : 'red'} glow />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="glass-card-quantum p-5">
          <div className="flex items-center gap-2 mb-4">
            <Zap className="w-5 h-5 text-quantum-red" />
            <h3 className="text-sm font-semibold text-quantum-fg">Anomalias Detectadas</h3>
            <span className="text-xs text-quantum-fgMuted ml-auto">vs. média dos últimos meses</span>
          </div>
          <AnomaliesPanel transactions={allTransactions} currentMonth={month} currentYear={year} />
        </div>

        <div className="glass-card-quantum p-5">
          <div className="flex items-center gap-2 mb-4">
            <BarChart3 className="w-5 h-5 text-quantum-accent" />
            <h3 className="text-sm font-semibold text-quantum-fg">Top Categorias do Mês</h3>
          </div>
          <div className="space-y-3">
            {topCats.length === 0 ? (
              <p className="text-sm text-quantum-fgMuted text-center py-4">Sem despesas registradas este mês.</p>
            ) : topCats.map((c, i) => {
              const maxVal = topCats[0]?.total ?? 1;
              const pct    = Math.round((c.total / maxVal) * 100);
              return (
                <motion.div key={c.cat} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }}>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="text-quantum-fg font-medium">{c.cat}</span>
                    <span className="text-quantum-accent font-mono font-semibold">{formatCurrency(c.total)}</span>
                  </div>
                  <div className="progress-quantum">
                    <motion.div initial={{ width: 0 }} animate={{ width: `${pct}%` }} transition={{ duration: 0.8, delay: i * 0.05 }} className="progress-quantum-fill" />
                  </div>
                </motion.div>
              );
            })}
          </div>
        </div>
      </div>

      <FixedExpensesRisk
        recurringTasks={recurringTasks}
        recurringCoverage={recurringCoverage}
        reportedIncome={balances.geral?.receitas ?? 0}
      />
      <AuditReportPanel key={`${year}-${month}`} transactions={transactions} balances={balances} currentMonth={month} currentYear={year} />
    </>
  );
}
