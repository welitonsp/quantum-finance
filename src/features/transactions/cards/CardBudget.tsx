// src/features/transactions/cards/CardBudget.tsx
// Orçamento do mês por categoria, visto do cartão (lote C): quanto cada
// orçamento já foi usado, quanto disso foi no cartão, para onde o ritmo leva,
// e um toque para criar orçamento nas categorias em que o cartão mais gasta
// (Itaú Controle de Gastos, YNAB, Monarch, Copilot).
import { useState } from 'react';
import { PiggyBank, Plus } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import { cardBudget, type BudgetLevel, type CardBudgetLine } from '../../../lib/cardBudget';
import { getCategoryBadgeClass } from '../../../shared/lib/categoryStyles';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

const LEVEL: Record<BudgetLevel, { bar: string; text: string; label: string }> = {
  ok: { bar: 'bg-emerald-500', text: 'text-emerald-400', label: 'Dentro' },
  atencao: { bar: 'bg-amber-500', text: 'text-amber-400', label: 'Perto do limite' },
  estourou: { bar: 'bg-rose-500', text: 'text-rose-400', label: 'Passou do limite' },
};

function BudgetRow({ line }: { line: CardBudgetLine }) {
  const lvl = LEVEL[line.level];
  const over = line.spentCents > line.targetCents;
  // Passou de verdade, ou só a projeção passa: o rótulo diz qual dos dois.
  const label = over || line.spentCents === line.targetCents
    ? 'Passou do limite'
    : line.projectedCents >= line.targetCents && line.targetCents > 0
      ? 'Pode passar do limite'
      : lvl.label;
  return (
    <li className="space-y-1.5 px-3 py-2.5 text-xs">
      <p className="flex items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2">
          <span className={`truncate rounded-md border px-1.5 py-0.5 font-semibold ${getCategoryBadgeClass(line.category)}`}>{line.category}</span>
          <span className={`shrink-0 text-[11px] font-semibold ${lvl.text}`}>{label}</span>
        </span>
        <span className="shrink-0 font-mono text-quantum-fg">
          <strong className="font-semibold">{brl(line.spentCents)}</strong>
          <span className="text-quantum-fgMuted"> de {brl(line.targetCents)}</span>
        </span>
      </p>
      <div
        className="h-2 w-full rounded-full bg-quantum-bg"
        role="progressbar"
        aria-label={`Orçamento de ${line.category} usado`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, line.usedPct)}
      >
        <div className={`h-2 rounded-full ${lvl.bar}`} style={{ width: `${Math.min(100, Math.max(line.usedPct, line.spentCents > 0 ? 2 : 0))}%` }} />
      </div>
      <p className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-quantum-fgMuted">
        <span>{brl(line.cardCents)} no cartão</span>
        {over ? (
          <span className={lvl.text}>{brl(line.spentCents - line.targetCents)} acima do orçamento</span>
        ) : (
          <span>sobram {brl(line.targetCents - line.spentCents)}</span>
        )}
        {line.projectedCents > line.spentCents && line.projectedCents > line.targetCents && !over && (
          <span className={lvl.text}>no ritmo atual, chega a {brl(line.projectedCents)}</span>
        )}
      </p>
    </li>
  );
}

interface Props {
  transactions: readonly Transaction[];
  budgets: ReadonlyArray<{ category: string; month: string; targetAmountCents: number; limitCents?: number }>;
  cardId: string;
  todayISO: string;
  /** Cria o orçamento do mês da categoria. Sem ela, as sugestões só aparecem como texto. */
  onCreateBudget?: (category: string, targetCents: number) => Promise<void>;
}

export default function CardBudget({ transactions, budgets, cardId, todayISO, onCreateBudget }: Props) {
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState('');
  const data = cardBudget(transactions, budgets, cardId, todayISO);
  const monthName = MESES[Number(data.month.slice(5, 7)) - 1] ?? data.month;

  const create = async (category: string, cents: number) => {
    if (!onCreateBudget) return;
    setSaving(category);
    setError('');
    try {
      await onCreateBudget(category, cents);
    } catch (e) {
      setError(e instanceof Error && e.message ? e.message : 'Não foi possível criar o orçamento. Tente de novo.');
    } finally {
      setSaving(null);
    }
  };

  return (
    <section aria-label="Orçamento do mês" className="space-y-3 rounded-xl border border-quantum-border bg-quantum-card p-4">
      <div className="flex items-start justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-quantum-fg">
          <PiggyBank className="h-4 w-4 text-blue-400" aria-hidden="true" /> Orçamento do mês
        </h4>
        <span className="text-xs capitalize text-quantum-fgMuted">{monthName}</span>
      </div>

      {data.lines.length > 0 && (
        <ul aria-label="Orçamentos do mês" className="divide-y divide-quantum-border overflow-hidden rounded-xl border border-quantum-border">
          {data.lines.map(line => <BudgetRow key={line.category} line={line} />)}
        </ul>
      )}

      {data.suggestions.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs text-quantum-fg">
            {data.lines.length > 0 ? 'Também sem orçamento' : 'Sem orçamento ainda'}
            <span className="text-quantum-fgMuted">: onde o cartão mais gastou nos últimos 3 meses.</span>
          </p>
          <ul aria-label="Sugestões de orçamento" className="divide-y divide-quantum-border overflow-hidden rounded-xl border border-quantum-border">
            {data.suggestions.map(s => (
              <li key={s.category} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                <span className="min-w-0 space-y-0.5">
                  <span className={`inline-block max-w-full truncate rounded-md border px-1.5 py-0.5 font-semibold ${getCategoryBadgeClass(s.category)}`}>{s.category}</span>
                  <span className="block text-[11px] text-quantum-fgMuted">
                    média {brl(s.averageCents)} por mês, {brl(s.cardAverageCents)} no cartão
                  </span>
                </span>
                {onCreateBudget ? (
                  <button
                    type="button"
                    disabled={saving !== null}
                    onClick={() => void create(s.category, s.suggestedCents)}
                    aria-label={`Criar orçamento de ${s.category} de ${brl(s.suggestedCents)} para ${monthName}`}
                    className="inline-flex min-h-11 shrink-0 items-center gap-1 rounded-xl border border-blue-500/20 bg-blue-500/10 px-3 text-xs font-semibold text-blue-400 transition-colors hover:border-blue-400/40 hover:text-blue-300 focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent disabled:opacity-50"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    {saving === s.category ? 'Criando…' : `Criar ${brl(s.suggestedCents)}`}
                  </button>
                ) : (
                  <span className="shrink-0 font-mono text-quantum-fgMuted">sugestão {brl(s.suggestedCents)}</span>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {data.lines.length === 0 && data.suggestions.length === 0 && (
        <p className="text-xs text-quantum-fgMuted">
          Nenhum orçamento para {monthName}. Quando o cartão tiver compras nos últimos meses, eu sugiro valores aqui.
        </p>
      )}

      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}

      <p className="text-[11px] text-quantum-fgMuted">
        O orçamento vale para o mês de {monthName} e conta todos os gastos da categoria, no cartão e nas contas. A sugestão é a média com 10% de folga. Você ajusta os valores em Planejamento.
      </p>
    </section>
  );
}
