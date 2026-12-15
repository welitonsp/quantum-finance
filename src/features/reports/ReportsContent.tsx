// src/features/reports/ReportsContent.tsx
import { useState, useMemo } from 'react';
import { AreaChart, Area, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer } from 'recharts';
import { AlertCircle, TrendingUp, BarChart3 } from 'lucide-react';
import { PageHeader } from '../../shared/components/ui/PageHeader';
import { formatCompactCurrency, formatCurrency } from '../../utils/formatters';
import type { Transaction, Account } from '../../shared/types/transaction';
import { budgetFlowDirection, getTransactionAbsCentavos, isExpense, isIncome, isInvoicePayment } from '../../utils/transactionUtils';
import { fromCentavos } from '../../shared/types/money';
import { calcPareto, calcPatrimonyEvolution } from '../../utils/reportEngine';
import { normalizeCategoryName, type UserCategory } from '../../shared/schemas/categorySchemas';
import { TopTabs, ContextualAIButton, EmptyState } from '../../shared/components/ui';
import { parseTxDate, todayLocalISO } from '../../shared/lib/txDate';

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

const percent = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 1 });

function ExpenseBars({ rows }: { rows: ParetoItem[] }) {
  return (
    <ol className="divide-y divide-quantum-border">
      {rows.map(item => (
        <li key={item.name} className="space-y-2 py-4">
          <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
            <span className="min-w-0 break-words text-sm font-semibold text-quantum-fg">
              {item.isTop80 ? `#${item.rank} ${item.name}` : item.name}
            </span>
            <span className="break-all text-sm font-semibold tabular-nums text-quantum-fg">{formatCurrency(item.valor)}</span>
          </div>
          <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-quantum-bgSecondary">
            <div className="h-full rounded-full" style={{ width: `${item.pctIndividual}%`, backgroundColor: item.color }} />
          </div>
          <div className="flex flex-wrap justify-between gap-x-3 gap-y-1 text-xs tabular-nums text-quantum-fgMuted">
            <span>{percent.format(item.pctIndividual)}% do total</span>
            <span>{percent.format(item.pctAcumulada)}% acumulado</span>
          </div>
        </li>
      ))}
    </ol>
  );
}

function getCategoryColor(category: string, categories: UserCategory[]): string {
  const normalizedName = normalizeCategoryName(category);
  return categories.find(item => item.normalizedName === normalizedName)?.color
    ?? 'var(--q-accent)';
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

export default function ReportsContent({ transactions, accounts, accountBalancesConfirmed, categories = [], coverage = 'complete', loadingMore, onLoadMore }: Props) {
  const [activeTab,      setActiveTab]      = useState<'pareto' | 'tendencias'>('pareto');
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
      const cents = getTransactionAbsCentavos(tx);
      catTotalsCents[cat] = (catTotalsCents[cat] ?? 0) + cents;
      grandTotalCents += cents;
    }

    const sorted = Object.entries(catTotalsCents).sort((a, b) => b[1] - a[1]);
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
        color:         getCategoryColor(name, categories),
      };
    });
  }, [categories, paretoRows, timeFilter, todayKey]);

  const topCategoriesCount = paretoData.filter(d => d.isTop80).length;
  const top80Value = paretoData.filter(d => d.isTop80).reduce((sum, item) => sum + item.valor, 0);

  const aiInsights = useMemo<string[]>(() => {
    const topCategory = paretoData[0];
    if (!topCategory?.valor) return [];
    return [
      `As principais categorias somam ${formatCurrency(top80Value)} em despesas.`,
      `A categoria “${topCategory.name}” representa ${percent.format(topCategory.pctIndividual)}% das despesas filtradas.`,
      `Uma redução de 20% nessa categoria equivaleria a ${formatCurrency(topCategory.valor * 0.2)} no período.`,
    ];
  }, [paretoData, top80Value]);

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
    <div className="space-y-6 md:space-y-8 animate-in fade-in duration-500 relative z-10">
      <PageHeader title="Análises" icon={BarChart3} subtitle="Veja onde você mais gastou e como seus saldos mudaram." />

      {!complete && (
        <div className="bg-quantum-card border border-quantum-border rounded-2xl p-4">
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
          onChange={(id) => setActiveTab(id as 'pareto' | 'tendencias')}
          tabs={[
            { id: 'pareto',     label: 'Análise Pareto (80/20)' },
            { id: 'tendencias', label: 'Tendências' },
          ]}
        />
      )}

      {canShow && activeTab === 'pareto' && (
        <div role="tabpanel" id="tabpanel-pareto" aria-labelledby="tab-pareto" className="space-y-6 animate-in slide-in-from-bottom-4">
          <div className="min-w-0 rounded-2xl border border-quantum-border bg-quantum-card p-4 sm:p-6">
            <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
              <h3 className="text-lg font-semibold tracking-tight text-quantum-fg">Despesas por categoria</h3>
              <div className="grid w-full min-w-0 gap-3 sm:w-auto sm:grid-cols-2">
                <label className="min-w-0 text-xs font-medium text-quantum-fgMuted">
                  Período
                  <select aria-label="Período das despesas" value={timeFilter} onChange={e => setTimeFilter(e.target.value as TimeFilter)} className="input-quantum mt-1 min-w-0 cursor-pointer">
                    <option value="30d">Últimos 30 dias</option>
                    <option value="90d">Últimos 90 dias</option>
                    <option value="180d">Últimos 180 dias</option>
                    <option value="all">Todo o Histórico</option>
                  </select>
                </label>
                <label className="min-w-0 text-xs font-medium text-quantum-fgMuted">
                  Tipo de despesa
                  <select aria-label="Tipo de despesa" value={expenseFilter} onChange={e => setExpenseFilter(e.target.value as ExpenseFilter)} className="input-quantum mt-1 min-w-0 cursor-pointer">
                    <option value="all">Todas as despesas</option>
                    <option value="variables">Apenas variáveis</option>
                  </select>
                </label>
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
                {topCategoriesCount > 0 && (
                  <div className="rounded-xl bg-quantum-bgSecondary p-4">
                    <h4 className="text-sm font-semibold text-quantum-fg">
                      Principais despesas ({topCategoriesCount} {topCategoriesCount === 1 ? 'categoria' : 'categorias'} = {formatCurrency(top80Value)})
                    </h4>
                    <p className="mt-1 text-sm text-quantum-fgMuted">
                      Em ordem de valor, {topCategoriesCount === 1 ? 'a primeira categoria representa' : 'essas categorias representam'}{' '}
                      <strong className="tabular-nums text-quantum-accent">{percent.format(paretoData[topCategoriesCount - 1]!.pctAcumulada)}%</strong>{' '}
                      {paretoComplete ? 'das despesas filtradas.' : 'das despesas disponíveis neste recorte.'}
                    </p>
                  </div>
                )}
                <ExpenseBars rows={paretoData.slice(0, topCategoriesCount)} />
                {paretoData.length > topCategoriesCount && (
                  <details className="border-t border-quantum-border">
                    <summary className="cursor-pointer py-3 text-sm font-semibold text-quantum-accent">
                      Outras categorias ({paretoData.length - topCategoriesCount})
                    </summary>
                    <ExpenseBars rows={paretoData.slice(topCategoriesCount)} />
                  </details>
                )}
                {paretoComplete && topCategoriesCount > 0 && <div className="flex justify-end mt-4">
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
              </>
            ) : (
              <div className="border-2 border-dashed border-quantum-border rounded-2xl">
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

      {canShow && activeTab === 'tendencias' && (
        <div role="tabpanel" id="tabpanel-tendencias" aria-labelledby="tab-tendencias" className="space-y-6 animate-in slide-in-from-bottom-4">
          <div className="bg-quantum-card p-5 rounded-2xl border border-quantum-border">
            <h3 className="text-sm font-semibold text-quantum-fgMuted mb-4">
              Evolução estimada dos saldos (6 meses)
            </h3>
            {patrimonyData.length > 0 ? (
              <>
                <div aria-hidden="true" className="min-w-0">
                  <ResponsiveContainer width="100%" height={240}>
                    <AreaChart data={patrimonyData} margin={{ top: 12, right: 12, bottom: 0, left: 0 }} accessibilityLayer={false}>
                      <CartesianGrid vertical={false} stroke="var(--q-border)" strokeDasharray="4 4" />
                      <XAxis dataKey="monthLabel" minTickGap={12} stroke="var(--q-fg-muted)" fontSize={11} tickLine={false} axisLine={false} />
                      <YAxis width={76} stroke="var(--q-fg-muted)" fontSize={11} tickLine={false} axisLine={false} tickFormatter={(v: number) => formatCompactCurrency(v)} />
                      <Tooltip contentStyle={{ backgroundColor: 'var(--q-card)', borderColor: 'var(--q-border)', borderRadius: '12px', color: 'var(--q-fg)' }}
                        formatter={value => [typeof value === 'number' ? formatCurrency(value) : '—', 'Saldo estimado']} />
                      <Area type="linear" dataKey="patrimonio" stroke="var(--q-accent)" fill="var(--q-accent)" fillOpacity={0.1}
                        strokeWidth={2.5} dot={{ r: 3, fill: 'var(--q-card)' }} isAnimationActive={false} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
                <details className="mt-3 border-t border-quantum-border">
                  <summary className="cursor-pointer py-3 text-sm font-semibold text-quantum-accent">Ver saldos mês a mês</summary>
                  <table aria-label="Saldos estimados por mês" className="w-full table-fixed text-sm text-quantum-fg">
                    <thead><tr><th scope="col" className="w-1/3 py-2 text-left">Mês</th><th scope="col" className="text-right">Saldo estimado</th></tr></thead>
                    <tbody>{patrimonyData.map(point => (
                      <tr key={point.monthLabel} className="border-t border-quantum-border">
                        <th scope="row" className="py-2 text-left font-medium">{point.monthLabel}</th>
                        <td className="break-words text-right tabular-nums">{formatCurrency(point.patrimonio)}</td>
                      </tr>
                    ))}</tbody>
                  </table>
                </details>
              </>
            ) : (
              <div className="h-[300px] flex items-center justify-center">
                <EmptyState icon={TrendingUp} title={balanceUnavailableMessage} />
              </div>
            )}
          </div>

          <div className="bg-quantum-card p-5 rounded-2xl border border-quantum-border">
            <h3 className="text-sm font-semibold text-quantum-fgMuted mb-4">
              Pareto 80/20 — Despesas
            </h3>
            {trends.undatedExpenses && (
              <p role="status" className="mb-4 text-sm text-quantum-fgMuted">
                O gráfico exclui despesas sem data válida. Confira as datas em Movimentações.
              </p>
            )}
            {reportParetoData.length > 0 ? (
              <div>
                <p className="text-xs text-quantum-fgMuted">Histórico disponível até hoje. Barras em relação à maior despesa por categoria.</p>
                <ol className="divide-y divide-quantum-border">
                  {reportParetoData.map(item => (
                    <li key={item.category} className="space-y-2 py-3">
                      <div className="flex flex-wrap justify-between gap-2 text-sm text-quantum-fg">
                        <span className="min-w-0 break-words">{item.category}</span>
                        <span className="break-all font-semibold tabular-nums">{formatCurrency(item.total)}</span>
                      </div>
                      <div aria-hidden="true" className="h-2 overflow-hidden rounded-full bg-quantum-bgSecondary">
                        <div className="h-full rounded-full bg-quantum-accent" style={{ width: `${item.total / reportParetoData[0]!.total * 100}%` }} />
                      </div>
                      <p className="text-xs tabular-nums text-quantum-fgMuted">{percent.format(item.cumPct)}% acumulado</p>
                    </li>
                  ))}
                </ol>
              </div>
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
