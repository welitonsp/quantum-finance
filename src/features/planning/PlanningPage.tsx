import { useMemo } from 'react';
import { Target, BookMarked } from 'lucide-react';
import { useTransactions } from '../../hooks/useTransactions';
import { useFinancialMetrics } from '../../hooks/useFinancialMetrics';
import { useAccounts } from '../../hooks/useAccounts';
import BudgetWidget from '../../components/BudgetWidget';
import GoalsPanel from '../../components/GoalsPanel';
import RemuneracaoPanel from '../remuneracao/RemuneracaoPanel';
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

  if (loading) return <LoadingPage label="Carregando planejamento..." />;

  return (
    <div className="max-w-5xl mx-auto space-y-8 py-4">
      {/* Cabeçalho */}
      <div className="flex items-center gap-3">
        <div className="w-10 h-10 rounded-2xl bg-quantum-accent/10 border border-quantum-accent/25 flex items-center justify-center">
          <Target className="w-5 h-5 text-quantum-accent" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-quantum-fg">Planejamento</h1>
          <p className="text-xs text-quantum-fgMuted">Orçamentos por categoria + metas de poupança</p>
        </div>
      </div>

      <RemuneracaoPanel uid={uid} />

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
