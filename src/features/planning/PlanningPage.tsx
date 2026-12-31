import LifePlan from './LifePlan';
import type { Asset } from '../../hooks/useAssets';
import { Contracts } from './Prevention';
import type { RecurringTask } from '../../shared/types/transaction';
import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useMemo } from 'react';
import { Target, BookMarked, Banknote, ChevronRight } from 'lucide-react';
import { useTransactions } from '../../hooks/useTransactions';
import { useAutoLoadFullHistory } from '../../hooks/useAutoLoadFullHistory';
import { useCreditCards } from '../../hooks/useCreditCards';
import { markInvoicesWithoutDetail } from '../../lib/invoiceDetail';
import { useFinancialMetrics } from '../../hooks/useFinancialMetrics';
import { useAccounts } from '../../hooks/useAccounts';
import BudgetWidget from '../../components/BudgetWidget';
import MonthPlanCard from './monthPlan/MonthPlanCard';
import NonMonthlyCard from './nonMonthly/NonMonthlyCard';
import { currentMonthStr, useBudgets } from '../../hooks/useBudgets';
import { todayLocalISO } from '../../shared/lib/txDate';
import GoalsPanel from '../../components/GoalsPanel';
import { LoadingPage } from '../../shared/components/ui';
import PayrollReferenceCard from '../remuneracao/PayrollReferenceCard';
import { PAYROLL_SAVE_ENABLED } from '../remuneracao/payrollSaveEnabled';
import { useNavigation } from '../../contexts/NavigationContext';
import { toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import type { GroupedCategoryLike } from '../../shared/data/categoryCatalog';

interface Props {
  assets?: Asset[];
  tasks?: RecurringTask[];
  available?: number | null;
  privateMode?: boolean;
  uid: string;
  /** Categorias da pessoa: dizem o grupo das que ela criou (Energia, Escola…). */
  categories?: ReadonlyArray<GroupedCategoryLike>;
}

export default function PlanningPage({ uid, assets = [], tasks = [], available = null, privateMode = false, categories }: Props) {
  const {
    transactions: rawTransactions, loading, error, hasMoreTransactions, isLoadingMore, loadMoreFailures, loadMoreTransactions,
  } = useTransactions(uid);
  // Médias, gasto do mês e sobra do mês passado precisam do histórico inteiro.
  useAutoLoadFullHistory({
    uid, enabled: !loading && !error, hasMore: hasMoreTransactions, isLoadingMore, failures: loadMoreFailures, loadMore: loadMoreTransactions,
  });
  const historyComplete = !loading && !error && !hasMoreTransactions;
  const { cards } = useCreditCards(uid, rawTransactions);
  const transactions = useMemo(() => markInvoicesWithoutDetail(rawTransactions, cards), [rawTransactions, cards]);
  const { setCurrentPage } = useNavigation();

  const { budgets, loading: budgetsLoading, addBudget, updateBudget } = useBudgets(uid, transactions, { historyComplete });

  const { accounts } = useAccounts(uid);
  const hoje = new Date();
  // Mês corrente + contas: sem isso as métricas somavam o histórico inteiro
  // como "despesa mensal" e as receitas como "dinheiro guardado".
  const { metrics } = useFinancialMetrics(uid, transactions, accounts, hoje.getMonth() + 1, hoje.getFullYear(), undefined, undefined, 0, categories);

  // Reserva de emergência: custo de vida ESSENCIAL médio dos últimos meses
  // fechados (mesma base do Score), não o gasto do mês até hoje.
  const monthlyExpensesCents = useMemo(
    () => (metrics?.custoEssencialMensal && metrics.custoEssencialMensal > 0
      ? toCentavos(metrics.custoEssencialMensal) as Centavos
      : undefined),
    [metrics],
  );

  if (loading) return <LoadingPage label="Carregando planejamento..." />;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={Target}
        title="Planejamento"
        subtitle="Orçamentos por categoria e metas de poupança"
      />

      {/* Plano do mês: conta do mês típico e limites com um toque */}
      <MonthPlanCard
        transactions={transactions}
        budgets={budgets}
        loading={budgetsLoading}
        month={currentMonthStr()}
        todayISO={todayLocalISO()}
        addBudget={addBudget}
        updateBudget={updateBudget}
      />

      {/* Gastos de época: picos acima do normal e quanto separar por mês */}
      <NonMonthlyCard transactions={transactions} todayISO={todayLocalISO()} />
      {!privateMode && historyComplete && <Contracts tasks={tasks} transactions={transactions} />}
      {!privateMode && <LifePlan key={uid} assets={assets} available={available} essential={monthlyExpensesCents}
        navigate={setCurrentPage} transactions={transactions} complete={historyComplete} />}

      {/* Atalho para a renda conferida (D1 da P15: módulo próprio, com atalho aqui) */}
      <button
        type="button"
        onClick={() => setCurrentPage('remuneracao')}
        className="flex min-h-11 w-full items-center gap-3 rounded-xl border border-quantum-border bg-quantum-card px-4 py-3 text-left text-sm hover:border-quantum-accent/40 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
      >
        <Banknote aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
        <span className="min-w-0 flex-1">
          <span className="block font-semibold text-quantum-fg">Abrir Remuneração</span>
          <span className="block text-quantum-fgMuted">Confira contracheque e ficha anual antes de planejar a renda do mês.</span>
        </span>
        <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" />
      </button>

      {PAYROLL_SAVE_ENABLED && <PayrollReferenceCard uid={uid} />}

      {/* Orçamentos */}
      <section aria-labelledby="budgets-heading">
        <div className="flex items-center gap-2 mb-4">
          <BookMarked className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="budgets-heading" className="text-sm font-semibold text-quantum-fgMuted">
            Orçamentos por Categoria
          </h2>
        </div>
        <BudgetWidget uid={uid} transactions={transactions} historyComplete={historyComplete} />
      </section>

      {/* Metas */}
      <section aria-labelledby="goals-heading">
        <div className="flex items-center gap-2 mb-4">
          <Target className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="goals-heading" className="text-sm font-semibold text-quantum-fgMuted">
            Metas de Poupança
          </h2>
        </div>
        <GoalsPanel
          scenario={{ available, privateMode }}
          uid={uid}
          {...(metrics?.ativosCents !== undefined ? { ativosCents: metrics.ativosCents } : {})}
          {...(monthlyExpensesCents !== undefined ? { monthlyExpensesCents } : {})}
        />
      </section>
    </div>
  );
}
