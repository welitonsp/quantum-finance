import { useState, useMemo } from 'react';
import { TrendingDown, Target } from 'lucide-react';
import { ModuleSection } from '../../shared/components/ui/ModuleLayout';

import type { Debt } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import { formatBRL, toCentavos } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import {
  compareDebtStrategies,
  type DebtStrategyInput,
  type DebtStrategyKind,
  type DebtStrategyResult,
} from '../../lib/debtStrategy';


const STRATEGY_LABELS: Record<DebtStrategyKind, string> = {
  avalanche: 'Avalanche (maior juro primeiro)',
  snowball:  'Bola de neve (menor saldo primeiro)',
};

function monthsLabel(months: number): string {
  if (months <= 0) return '—';
  const y = Math.floor(months / 12);
  const m = months % 12;
  if (y === 0) return `${m} ${m === 1 ? 'mês' : 'meses'}`;
  if (m === 0) return `${y} ${y === 1 ? 'ano' : 'anos'}`;
  return `${y} ${y === 1 ? 'ano' : 'anos'} e ${m} ${m === 1 ? 'mês' : 'meses'}`;
}

function StrategyCard({ result, isRecommended, title }: { result: DebtStrategyResult; isRecommended: boolean; title?: string }) {
  return (
    <div className={`rounded-xl border p-4 space-y-2 ${isRecommended ? 'border-blue-500/40 bg-blue-500/5' : 'border-quantum-border bg-quantum-bg'}`}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-quantum-fg">{title ?? STRATEGY_LABELS[result.strategy]}</span>
        {isRecommended && (
          <span className="text-xs font-semibold px-2 py-0.5 rounded-full text-quantum-accent bg-quantum-accent/10">
            Recomendada
          </span>
        )}
      </div>
      {result.feasible ? (
        <>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Prazo de quitação</span>
            <span className="text-sm font-semibold text-quantum-fg">{monthsLabel(result.months)}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Juros totais</span>
            <span className="text-sm font-semibold text-quantum-fg">{formatBRL(result.totalInterestCents)}</span>
          </div>
          <div className="flex items-baseline justify-between">
            <span className="text-xs text-quantum-fgMuted">Total desembolsado</span>
            <span className="text-sm font-semibold text-quantum-fg">{formatBRL(result.totalPaidCents)}</span>
          </div>
          {result.order.length > 1 && (
            <p className="text-xs text-quantum-fgMuted pt-1 border-t border-quantum-border/60">
              Ordem: {result.order.map(o => o.name).join(' → ')}
            </p>
          )}
        </>
      ) : (
        <p className="text-xs text-amber-400">{result.reason}</p>
      )}
    </div>
  );
}

/** Quanto tempo e juros até quitar tudo, pelas duas estratégias. */
export function PayoffPlanner({ debts }: { debts: Debt[] }) {
  const [budgetRaw, setBudgetRaw] = useState('');

  const inputs = useMemo<DebtStrategyInput[]>(
    () => debts.map(d => {
      const { totalCents, feeCents } = debtInstallment(d);
      return {
        id: d.id,
        name: d.name,
        remainingCents: d.remainingCents,
        monthlyInterestRate: d.interestRate,
        // seguro e taxas não abatem a dívida: ficam fora do plano
        minPaymentCents: (totalCents - feeCents) as Centavos,
      };
    }),
    [debts],
  );
  const defaultBudgetCents = useMemo(
    () => inputs.reduce((sum, d) => sum + d.minPaymentCents, 0) as Centavos,
    [inputs],
  );
  const sacDebts = debts.filter(d => d.amortization === 'sac');

  const budgetCents = useMemo<Centavos>(() => {
    if (!budgetRaw.trim()) return defaultBudgetCents;
    try {
      const c = toCentavos(budgetRaw);
      return c > 0 ? c : defaultBudgetCents;
    } catch {
      return defaultBudgetCents;
    }
  }, [budgetRaw, defaultBudgetCents]);

  const comparison = useMemo(() => compareDebtStrategies(inputs, budgetCents), [inputs, budgetCents]);

  // Com uma dívida só, as duas estratégias são a mesma conta: mostra um quadro.
  const single = inputs.length === 1;
  const bothFeasible = comparison.avalanche.feasible && comparison.snowball.feasible;

  return (
    <ModuleSection
      title="Plano de Quitação"
      icon={Target}
      description={single
        ? 'Veja quando a dívida acaba e quanto ela custa em juros.'
        : 'Compare quitar primeiro o maior juro ou a menor dívida.'}
    >
      <div className="space-y-1.5">
        <label htmlFor="payoff-budget" className="block text-xs font-semibold text-quantum-fgMuted">
          Orçamento mensal para dívidas (R$)
        </label>
        <input
          id="payoff-budget"
          type="text"
          inputMode="decimal"
          placeholder={formatBRL(defaultBudgetCents).replace('R$', '').trim()}
          value={budgetRaw}
          onChange={e => setBudgetRaw(e.target.value)}
          className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50"
        />
        <p className="text-xs text-quantum-fgMuted">
          Vazio usa o mínimo estimado ({formatBRL(defaultBudgetCents)}). Aumente para acelerar a quitação.
        </p>
        {sacDebts.length > 0 && (
          <p className="text-xs text-quantum-fgMuted">
            Este plano mantém o pagamento sempre igual, sem seguro, taxas nem correção do saldo. A parcela de {sacDebts.map(d => d.name).join(', ')} diminui
            todo mês, então a sobra adianta a dívida e o prazo aqui fica menor que o do contrato.
          </p>
        )}
      </div>

      {single ? (
        <StrategyCard result={comparison.avalanche} isRecommended={false} title="Com esse pagamento por mês" />
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <StrategyCard result={comparison.avalanche} isRecommended={comparison.recommended === 'avalanche'} />
          <StrategyCard result={comparison.snowball} isRecommended={comparison.recommended === 'snowball'} />
        </div>
      )}

      {bothFeasible && comparison.interestSavingsCents > 0 && (
        <div className="flex items-start gap-2 text-xs bg-blue-500/5 border border-blue-500/20 rounded-xl p-3">
          <TrendingDown className="w-4 h-4 text-blue-400 shrink-0 mt-0.5" />
          <span className="text-quantum-fg">
            A estratégia <span className="font-semibold">avalanche</span> economiza{' '}
            <span className="font-semibold text-blue-400">{formatBRL(comparison.interestSavingsCents)}</span> em juros
            {comparison.monthsDifference !== 0 && (
              <> e {comparison.monthsDifference > 0 ? 'antecipa' : 'atrasa'} a quitação em{' '}
                {Math.abs(comparison.monthsDifference)} {Math.abs(comparison.monthsDifference) === 1 ? 'mês' : 'meses'}</>
            )}
            {' '}em relação à bola de neve.
          </span>
        </div>
      )}
    </ModuleSection>
  );
}
