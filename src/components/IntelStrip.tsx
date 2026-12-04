import { useMemo, memo } from 'react';
import { TrendingDown, TrendingUp, Minus, AlertTriangle, ShieldCheck, Target, ChevronsUp } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { formatPercent, roundForDisplay } from '../utils/formatters';

interface Props {
  savingsRate: number;
  debtRatio: number;
  goalProgress: number;
  savingsGoalPercent: number;
}

interface IntelItem {
  c: 'red' | 'amber' | 'emerald';
  Icon: LucideIcon;
  title: string;
  body: string;
}

export const IntelStrip = memo(({ savingsRate, debtRatio, goalProgress, savingsGoalPercent }: Props) => {
  const items = useMemo((): IntelItem[] => {
    // Classifica pelo mesmo valor arredondado que é exibido, para que o texto
    // nunca contradiga o card perto dos limiares (ex.: 9,96 → "10,0%" não é "abaixo de 10%").
    const savings = roundForDisplay(savingsRate, 1);
    const goal    = roundForDisplay(savingsGoalPercent, 0);
    const debt    = roundForDisplay(debtRatio, 0);
    const prog    = roundForDisplay(goalProgress, 0);
    return [
      savings < 0
        ? { c: 'red',     Icon: TrendingDown, title: 'Gasto Acima da Receita', body: 'As saídas do mês passaram das entradas' }
        : savings < 10
        ? { c: 'red',     Icon: TrendingDown, title: 'Poupança Crítica',     body: `Apenas ${formatPercent(savings, 1)} retidos — meta mínima: ${formatPercent(goal, 0)}` }
        : savings >= goal
          ? { c: 'emerald', Icon: TrendingUp,   title: 'Poupança Sólida',      body: `${formatPercent(savings, 1)} da renda preservada mensalmente` }
          : { c: 'amber',   Icon: Minus,        title: 'Poupança Moderada',    body: `${formatPercent(savings, 1)} retidos — amplie para ${formatPercent(goal, 0)}` },
      debt > 70
        ? { c: 'red',     Icon: AlertTriangle, title: 'Renda Comprometida',   body: `${formatPercent(debt, 0)} em despesas — reduza fixos` }
        : { c: 'emerald', Icon: ShieldCheck,   title: 'Despesas Controladas', body: `${formatPercent(debt, 0)} de comprometimento de renda` },
      prog < 50
        ? { c: 'amber',   Icon: Target,        title: 'Meta Atrasada',        body: `${formatPercent(prog, 0)} concluído — revise cortes` }
        : prog >= 90
          ? { c: 'emerald', Icon: ChevronsUp,  title: 'Meta Quase Batida',    body: `${formatPercent(prog, 0)} — no trilho certo` }
          : { c: 'amber',   Icon: Target,      title: 'Progresso Parcial',    body: `${formatPercent(prog, 0)} da meta atingido este mês` },
    ];
  }, [savingsRate, debtRatio, goalProgress, savingsGoalPercent]);

  const colorClasses: Record<string, string> = {
    red:     'border-l-red-500 bg-red-500/5 border-red-500/20 text-red-400',
    amber:   'border-l-amber-500 bg-amber-500/5 border-amber-500/20 text-amber-400',
    emerald: 'border-l-emerald-500 bg-emerald-500/5 border-emerald-500/20 text-emerald-400',
  };

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {items.map((item, idx) => (
        <div key={idx} className={`border-l-3 rounded-xl p-4 flex flex-col gap-2 transition-all hover:scale-[1.02] ${colorClasses[item.c]}`}
             style={{ borderLeftWidth: '3px', borderLeftColor: 'currentColor' }}>
          <div className="flex items-center gap-2">
            <item.Icon className="w-4 h-4" />
            <span className="text-xs font-bold uppercase tracking-wide">{item.title}</span>
          </div>
          <p className="text-sm text-quantum-fg leading-relaxed">{item.body}</p>
        </div>
      ))}
    </div>
  );
});
