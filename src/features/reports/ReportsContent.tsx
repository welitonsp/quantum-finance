// src/features/reports/ReportsContent.tsx
import { useState, useMemo } from 'react';
import { AreaChart, Area, XAxis, YAxis, Tooltip, ResponsiveContainer } from 'recharts';
import { Filter, AlertCircle, Calendar, Scissors, TrendingUp, BarChart3 } from 'lucide-react';
import { formatCompactCurrency, formatCurrency, formatPercent } from '../../utils/formatters';
import type { Transaction, Account } from '../../shared/types/transaction';
import { budgetFlowCents, budgetFlowDirection, isExpense, isIncome, isInvoicePayment } from '../../utils/transactionUtils';
import { fromCentavos } from '../../shared/types/money';
import { calcPareto, calcPatrimonyEvolution } from '../../utils/reportEngine';
import { normalizeCategoryName, type UserCategory } from '../../shared/schemas/categorySchemas';
import { TopTabs, ContextualAIButton, EmptyState } from '../../shared/components/ui';
import { parseTxDate, todayLocalISO } from '../../shared/lib/txDate';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import YearReviewPanel from './retrospective/YearReviewPanel';

interface Props {
  transactions: Transaction[];
  accounts?:    Account[];
  accountBalancesConfirmed: boolean;
  categories?:  UserCategory[];
  coverage?: 'complete' | 'loading' | 'unavailable' | 'filtered' | 'partial';
  loadingMore?: boolean;
  onLoadMore?: () => void;
}

interface ParetoItem {
  name:          string;
  valor:         number;
  pctIndividual: number;
  pctAcumulada:  number;
  isTop80:       boolean;
  rank:          number;
  color:         string;
}

type TimeFilter    = '30d' | '90d' | '180d' | 'all';
type ExpenseFilter = 'all' | 'variables';

const LOW_CUTTABLE_DEFAULT_CATEGORIES = new Set([
  'moradia',
  'assinaturas',
  'educacao',
  'impostos/taxas',
  'saude',
]);

const PARETO_FALLBACK_COLORS = ['#3B82F6', '#06B6D4', '#8B5CF6', '#F59E0B', '#10B981', '#F43F5E'];

function getCategoryColor(category: string, categories: UserCategory[], index: number): string {
  const normalizedName = normalizeCategoryName(category);
  return categories.find(item => item.normalizedName === normalizedName)?.color
    ?? PARETO_FALLBACK_COLORS[index % PARETO_FALLBACK_COLORS.length]
    ?? PARETO_FALLBACK_COLORS[0]!;
}

function isLowCuttableCategory(category: string | undefined, categories: UserCategory[]): boolean {
  if (!category) return false;
  const normalizedName = normalizeCategoryName(category);
  const catalogCategory = categories.find(item => item.normalizedName === normalizedName);
  if (catalogCategory && catalogCategory.type === 'entrada') return true;
  return LOW_CUTTABLE_DEFAULT_CATEGORIES.has(normalizedName);
}

const CIVIL_DATE = /^\d{4}-\d{2}-\d{2}$/;

function reportDate(value: unknown): Date | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  if (/^\d{4}-/.test(value)) {
    const civil = /^(\d{4}-\d{2}-\d{2})(?:[T ](?:[01]\d|2[0-3]):.+)?$/.exec(value)?.[1];
    if (!civil) return null;
    const expected = new Date(civil + 'T00:00:00Z');
    if (!Number.isFinite(expected.getTime()) || expected.toISOString().slice(0, 10) !== civil) return null;
  }
  const date = parseTxDate(value);
  return Number.isFinite(date.getTime()) ? date : null;
}

function dayAfter(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + 1);
}

const isReportExpense = (tx: Transaction) => budgetFlowDirection(tx) === 'expense';

/** Uma categoria por linha: nome inteiro, valor e barra na mesma escala, sem segundo eixo. */
function CategoryBars({ items, max, strong = false }: {
  items: Pick<ParetoItem, 'name' | 'valor' | 'pctIndividual' | 'rank'>[]; max: number; strong?: boolean;
}) {
  return (
    <ol className="space-y-3">
      {items.map(item => (
        <li key={item.name}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 break-words font-medium text-quantum-fg">{strong ? `#${item.rank} ${item.name}` : item.name}</span>
            <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">
              {formatCurrency(item.valor)}
              <span className="ml-2 inline-block w-12 text-right font-normal text-quantum-fgMuted">{formatPercent(item.pctIndividual)}</span>
            </span>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-2.5 rounded bg-quantum-bgSecondary">
            <div className={`h-full rounded ${strong ? 'bg-quantum-accent' : 'bg-quantum-fgMuted/60'}`}
              style={{ width: `${max > 0 ? Math.max(1, (item.valor / max) * 100) : 0}%` }} />
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function ReportsContent({ transactions, accounts, accountBalancesConfirmed, categories = [], coverage = 'complete', loadingMore, onLoadMore }: Props) {
  const [activeTab,      setActiveTab]      = useState<'pareto' | 'tendencias' | 'retrospectiva'>('pareto');
  const [timeFilter,     setTimeFilter]     = useState<TimeFilter>('30d');
  const [expenseFilter,  setExpenseFilter]  = useState<ExpenseFilter>('all');
  const complete = coverage === 'complete';
  const canShow = complete || coverage === 'partial';
  const coverageMessage = {
    loading: 'Carregando lançamentos para os relatórios.',
    unavailable: 'Não foi possível carregar os lançamentos. Os relatórios estão indisponíveis.',
    filtered: 'Limpe a busca e o filtro de categoria em Movimentações para consultar os relatórios.',
    partial: 'Histórico parcial. Os gráficos de despesas consideram só os lançamentos carregados.',
    complete: '',
  }[coverage];

  const reportRows = useMemo(() => transactions.map(tx => {
    const ledgerDate = reportDate(tx.date);
    const paretoSource = tx.date ?? tx.createdAt;
    return { tx, ledgerDate, paretoDate: paretoSource === tx.date ? ledgerDate : reportDate(paretoSource) };
  }), [transactions]);
  const paretoRows = useMemo(() => reportRows.filter(({ tx }) =>
    isReportExpense(tx) && (expenseFilter === 'all' || !isLowCuttableCategory(tx.category, categories)),
  ), [reportRows, categories, expenseFilter]);
  const hasUndatedExpenses = paretoRows.some(row => row.paretoDate === null);
  const paretoComplete = complete && !hasUndatedExpenses;
  const todayKey = todayLocalISO();

  const paretoData = useMemo<ParetoItem[]>(() => {
    if (paretoRows.length === 0) return [];

    const catTotalsCents: Record<string, number> = {};
    let grandTotalCents = 0;
    const agora = new Date();
    // Fim de hoje (meia-noite local de amanhã): parcelas e lançamentos agendados
    // para depois de hoje ainda não aconteceram e não entram no período.
    const fimDeHoje = dayAfter(parseTxDate(todayKey));

    for (const { tx, paretoDate } of paretoRows) {
      if (paretoDate === null && timeFilter !== 'all') continue;
      if (paretoDate && paretoDate >= fimDeHoje) continue;
      const diffDias = paretoDate ? (agora.getTime() - paretoDate.getTime()) / (1000 * 60 * 60 * 24) : 0;
      if (timeFilter === '30d' && diffDias > 30) continue;
      if (timeFilter === '90d' && diffDias > 90) continue;
      if (timeFilter === '180d' && diffDias > 180) continue;

      const cat = tx.category ?? 'Diversos';
      catTotalsCents[cat] = (catTotalsCents[cat] ?? 0) + budgetFlowCents(tx);
    }

    // Categoria em que o estorno cobriu o gasto não entra na lista nem no total.
    const spent = Object.entries(catTotalsCents).filter(([, cents]) => cents > 0);
    for (const [, cents] of spent) grandTotalCents += cents;
    const sorted = spent.sort((a, b) => b[1] - a[1]);
    let acumuladoCents = 0;
    // Menor acumulado em centavos que cobre pelo menos 80% do total.
    const cutoffCents = grandTotalCents - Math.floor(grandTotalCents / 5);

    return sorted.map(([name, cents], index) => {
      // Inclui a categoria que faz o acumulado atingir ou ultrapassar o corte.
      const isTop80 = cents > 0 && acumuladoCents < cutoffCents;
      acumuladoCents += cents;
      return {
        name,
        valor:         fromCentavos(cents),
        pctIndividual: grandTotalCents > 0 ? Number(((cents / grandTotalCents) * 100).toFixed(1)) : 0,
        pctAcumulada:  grandTotalCents > 0 ? Number(((acumuladoCents / grandTotalCents) * 100).toFixed(1)) : 0,
        isTop80,
        rank:          index + 1,
        color:         getCategoryColor(name, categories, index),
      };
    });
  }, [categories, paretoRows, timeFilter, todayKey]);

  const topCategoriesCount = paretoData.filter(d => d.isTop80).length;
  const top80Value = paretoData.filter(d => d.isTop80).reduce((sum, item) => sum + item.valor, 0);

  const top80Percent = paretoData[topCategoriesCount - 1]?.pctAcumulada ?? 0;

  const aiInsights = useMemo<string[]>(() => {
    if (paretoData.length === 0) return [];
    const topCategory = paretoData[0]!;
    return [
      `Os seus ${topCategoriesCount} maiores ralos representam ${formatCurrency(top80Value)} dos gastos neste período.`,
      `A categoria "${topCategory.name}" sozinha consome ${topCategory.pctIndividual}% do seu dinheiro.`,
      `Foco Tático: Reduzir 20% em "${topCategory.name}" gera uma economia de ${formatCurrency(topCategory.valor * 0.2)}.`,
    ];
  }, [paretoData, topCategoriesCount, top80Value]);

  const trends = useMemo(() => {
    const tomorrow = dayAfter(parseTxDate(todayKey));
    const throughToday: Transaction[] = [];
    let undatedExpenses = false;
    let incompleteBalances = false;
    for (const { tx, ledgerDate } of reportRows) {
      if (!ledgerDate || ledgerDate < tomorrow) {
        if (isReportExpense(tx) && !ledgerDate) undatedExpenses = true;
        const ledgerExpense = isExpense(tx.type) && !isInvoicePayment(tx);
        // A série mensal aceita somente a data civil de lançamento, não a data de criação.
        if ((ledgerExpense || isIncome(tx.type)) && (!ledgerDate || !CIVIL_DATE.test(tx.date ?? ''))) {
          incompleteBalances = true;
        }
        if (ledgerDate) throughToday.push(tx);
      }
    }
    return { throughToday, undatedExpenses, incompleteBalances };
  }, [reportRows, todayKey]);
  const reportParetoData = useMemo(() => calcPareto(trends.throughToday), [trends]);
  const patrimonyData = useMemo(
    () => complete && accountBalancesConfirmed && !trends.incompleteBalances ? calcPatrimonyEvolution(trends.throughToday, accounts ?? [], new Date()) : [],
    [complete, accountBalancesConfirmed, trends, accounts],
  );
  const balanceUnavailableMessage = trends.incompleteBalances
    ? 'Evolução indisponível: há lançamentos sem data válida para a análise mensal.'
    : !complete
      ? 'Evolução indisponível enquanto o histórico estiver parcial.'
      : !accountBalancesConfirmed
        ? 'Evolução indisponível: o saldo atual das contas ainda não foi confirmado.'
        : 'Sem histórico de saldos suficiente.';

  return (
    <div className="quantum-page-workspace space-y-6 md:space-y-8 animate-in fade-in duration-500 relative z-10">
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4">
        <div>
          <h1 className="max-sm:sr-only text-2xl font-semibold text-quantum-fg">Relatórios</h1>
          <p className="text-sm text-quantum-fgMuted sm:mt-1">Veja para onde vai o seu dinheiro e como isso muda no tempo.</p>
        </div>
      </div>

      {!complete && (
        <div className={`${moduleCard} p-4`}>
          <p role="status" className="text-sm text-quantum-fgMuted">{coverageMessage}</p>
          {coverage === 'partial' && onLoadMore && (
            <button type="button" className="btn-quantum-secondary mt-2" onClick={onLoadMore} disabled={loadingMore}>
              {loadingMore ? 'Carregando lançamentos…' : 'Carregar mais lançamentos'}
            </button>
          )}
        </div>
      )}

      {canShow && (
        <TopTabs
          ariaLabel="Análises"
          activeId={activeTab}
          onChange={(id) => setActiveTab(id as 'pareto' | 'tendencias' | 'retrospectiva')}
          tabs={[
            { id: 'pareto',     label: 'Análise Pareto (80/20)' },
            { id: 'tendencias', label: 'Tendências' },
            { id: 'retrospectiva', label: 'Retrospectiva' },
          ]}
        />
      )}

      {canShow && activeTab === 'pareto' && (
        <div role="tabpanel" id="tabpanel-pareto" aria-labelledby="tab-pareto" className="space-y-6 animate-in slide-in-from-bottom-4">
          <div className={`${moduleCard} p-6 relative overflow-hidden`}>
            <div className="flex flex-col lg:flex-row items-start lg:items-center justify-between gap-6 mb-8">
              <div className="flex items-start gap-4">
                <div className="p-3 bg-blue-500/10 rounded-xl"><Filter aria-hidden="true" className="w-6 h-6 text-blue-400" /></div>
                <div>
                  <h2 className="text-lg font-semibold text-quantum-fg">Maiores gastos (regra 80/20)</h2>
                  <p className="text-sm text-quantum-fgMuted mt-1 max-w-lg">As poucas categorias que somam 80% do que você gasta.</p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3 bg-quantum-card/50 p-2 rounded-xl border border-quantum-border">
                <div className="flex items-center gap-1 bg-quantum-bg/50 p-1 rounded-xl border border-quantum-border">
                  <Calendar className="w-4 h-4 text-quantum-fgMuted ml-2" />
                  <select aria-label="Período das despesas" value={timeFilter} onChange={e => setTimeFilter(e.target.value as TimeFilter)} className="min-h-11 min-w-0 bg-transparent text-xs font-semibold text-quantum-fg px-2 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent rounded-lg cursor-pointer">
                    <option value="30d">Últimos 30 Dias</option>
                    <option value="90d">Últimos 3 Meses</option>
                    <option value="180d">Últimos 6 Meses</option>
                    <option value="all">Todo o Histórico</option>
                  </select>
                </div>
                <div className="flex items-center gap-1 bg-quantum-bg/50 p-1 rounded-xl border border-quantum-border">
                  <Scissors className="w-4 h-4 text-quantum-fgMuted ml-2" />
                  <select aria-label="Tipo de despesa" value={expenseFilter} onChange={e => setExpenseFilter(e.target.value as ExpenseFilter)} className="min-h-11 min-w-0 bg-transparent text-xs font-semibold text-quantum-fg px-2 py-1.5 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent rounded-lg cursor-pointer">
                    <option value="all">Todas as Despesas</option>
                    <option value="variables">Apenas Variáveis (Cortáveis)</option>
                  </select>
                </div>
              </div>
            </div>

            {hasUndatedExpenses && (
              <p role="status" className="mb-4 text-sm text-quantum-fgMuted">
                {timeFilter === 'all'
                  ? 'Todo o Histórico inclui despesas sem data válida, sem atribuí-las a um período.'
                  : 'Despesas sem data válida ficaram fora deste período. Os números são parciais.'}
                {' '}Confira as datas em Movimentações.
              </p>
            )}

            {paretoData.length > 0 ? (
              <>
                {paretoComplete && <div className="flex justify-end mb-4">
                  <ContextualAIButton label="Ver Dicas da IA" title="Recomendações Quânticas da IA" variant="solid">
                    <ul className="space-y-3 text-sm text-quantum-fg">
                      {aiInsights.map((insight, i) => (
                        <li key={i} className="flex gap-3">
                          <span className="text-quantum-fgMuted mt-0.5">•</span>
                          <span>{insight}</span>
                        </li>
                      ))}
                    </ul>
                  </ContextualAIButton>
                </div>}

                <h3 className="text-sm font-semibold text-quantum-fg">
                  Onde você mais gasta ({topCategoriesCount} {topCategoriesCount === 1 ? 'categoria' : 'categorias'} = {formatCurrency(top80Value)})
                </h3>
                <p className="mb-4 mt-1 text-sm text-quantum-fgMuted">Somadas, chegam a {formatPercent(top80Percent)} das despesas do período.</p>
                <CategoryBars items={paretoData.filter(d => d.isTop80)} max={paretoData[0]!.valor} strong />
                {paretoData.length > topCategoriesCount && (
                  <details className="mt-4">
                    <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-quantum-accent">
                      Ver as outras categorias ({paretoData.length - topCategoriesCount})
                    </summary>
                    <CategoryBars items={paretoData.filter(d => !d.isTop80)} max={paretoData[0]!.valor} />
                  </details>
                )}
              </>
            ) : (
              <div className="border-2 border-dashed border-quantum-border rounded-xl">
                <EmptyState
                  icon={AlertCircle}
                  title={paretoComplete ? "Sem dados para este filtro" : "Nenhuma despesa confirmada neste filtro"}
                  description={hasUndatedExpenses ? "Confira as datas dos lançamentos em Movimentações." : complete ? "Tente ampliar o período ou mudar o tipo de despesa." : "Carregue mais lançamentos para continuar a busca."}
                />
              </div>
            )}
          </div>
        </div>
      )}

      {canShow && activeTab === 'retrospectiva' && (
        <div role="tabpanel" id="tabpanel-retrospectiva" aria-labelledby="tab-retrospectiva" className="animate-in slide-in-from-bottom-4">
          {complete ? (
            <YearReviewPanel transactions={transactions} />
          ) : (
            <div className={`${moduleCard} p-4`}>
              <p role="status" className="text-sm text-quantum-fgMuted">A retrospectiva precisa do histórico inteiro. Carregue todos os lançamentos para ver o ano.</p>
            </div>
          )}
        </div>
      )}

      {canShow && activeTab === 'tendencias' && (
        <div role="tabpanel" id="tabpanel-tendencias" aria-labelledby="tab-tendencias" className="space-y-6 animate-in slide-in-from-bottom-4">
          <div className={`${moduleCard} p-5`}>
            <h2 className="text-sm font-semibold text-quantum-fgMuted mb-4">
              Evolução estimada dos saldos (6 meses)
            </h2>
            {patrimonyData.length > 0 ? (
              <ResponsiveContainer width="100%" height={300}>
                <AreaChart data={patrimonyData}>
                  <XAxis dataKey="monthLabel" stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} />
                  <YAxis stroke="#64748B" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatCompactCurrency(v)} width={76} />
                  <Tooltip contentStyle={{ backgroundColor: 'var(--q-card)', borderColor: 'var(--q-border)', borderRadius: '12px', color: 'var(--q-fg)' }} formatter={value => [formatCurrency(typeof value === 'number' ? value : 0), 'Saldo']} />
                  <Area type="monotone" dataKey="patrimonio" stroke="#6366F1" fill="#6366F1" fillOpacity={0.15} strokeWidth={2} />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-[300px] flex items-center justify-center">
                <EmptyState icon={TrendingUp} title={balanceUnavailableMessage} />
              </div>
            )}
          </div>

          <div className={`${moduleCard} p-5`}>
            <h2 className="text-sm font-semibold text-quantum-fgMuted mb-4">
              Pareto 80/20 — Despesas
            </h2>
            {trends.undatedExpenses && (
              <p role="status" className="mb-4 text-sm text-quantum-fgMuted">
                O gráfico exclui despesas sem data válida. Confira as datas em Movimentações.
              </p>
            )}
            {reportParetoData.length > 0 ? (
              <CategoryBars
                items={reportParetoData.map((d, i) => ({
                  name: d.category, valor: d.total, rank: i + 1,
                  pctIndividual: Number((d.cumPct - (reportParetoData[i - 1]?.cumPct ?? 0)).toFixed(1)),
                }))}
                max={reportParetoData[0]!.total} strong
              />
            ) : (
              <div className="h-[300px] flex items-center justify-center">
                <EmptyState icon={BarChart3} title={complete && !trends.undatedExpenses ? "Sem despesas para gerar o Pareto." : "Sem despesas com data válida entre os lançamentos carregados."} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
