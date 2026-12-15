import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useMemo } from 'react';
import { Target, BookMarked } from 'lucide-react';
import { useTransactions } from '../../hooks/useTransactions';
import { useFinancialMetrics } from '../../hooks/useFinancialMetrics';
import { useAccounts } from '../../hooks/useAccounts';
import BudgetWidget from '../../components/BudgetWidget';
import GoalsPanel from '../../components/GoalsPanel';
import { useNavigation } from '../../contexts/NavigationContext';
import { LoadingPage } from '../../shared/components/ui';
import { toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';

interface Props {
  uid: string;
}

export default function PlanningPage({ uid }: Props) {
  const { transactions, loading } = useTransactions(uid);

  const { accounts } = useAccounts(uid);
  const hoje = new Date();
  // Mês corrente + contas: sem isso as métricas somavam o histórico inteiro
  // como "despesa mensal" e as receitas como "dinheiro guardado".
  const { metrics } = useFinancialMetrics(uid, transactions, accounts, hoje.getMonth() + 1, hoje.getFullYear());

  // Reserva de emergência: custo de vida ESSENCIAL médio dos últimos meses
  // fechados (mesma base do Score), não o gasto do mês até hoje.
  const monthlyExpensesCents = useMemo(
    () => (metrics?.custoEssencialMensal && metrics.custoEssencialMensal > 0
      ? toCentavos(metrics.custoEssencialMensal) as Centavos
      : undefined),
    [metrics],
  );

  const { setCurrentPage } = useNavigation();
  if (loading) return <LoadingPage label="Carregando planejamento..." />;

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader
        icon={Target}
        title="Planejamento"
        subtitle="Orçamentos por categoria e metas de poupança"
      />

      <button type="button" onClick={() => setCurrentPage('remuneracao')}
        className="rounded-lg border border-quantum-fgMuted/30 px-4 py-3 text-left text-sm font-medium hover:underline">
        Abrir Remuneração <span aria-hidden="true">→</span>
      </button>

      {/* Orçamentos */}
      <section aria-labelledby="budgets-heading">
        <div className="flex items-center gap-2 mb-4">
          <BookMarked className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="budgets-heading" className="text-sm font-semibold text-quantum-fgMuted">
            Orçamentos por Categoria
          </h2>
        </div>
        <BudgetWidget uid={uid} transactions={transactions} />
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
          uid={uid}
          {...(metrics?.ativosCents !== undefined ? { ativosCents: metrics.ativosCents } : {})}
          {...(monthlyExpensesCents !== undefined ? { monthlyExpensesCents } : {})}
        />
      </section>
    </div>
  );
}
