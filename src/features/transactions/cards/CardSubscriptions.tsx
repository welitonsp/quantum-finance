// src/features/transactions/cards/CardSubscriptions.tsx
// Cobranças que se repetem no cartão, com o custo por mês e por ano e aviso
// quando o valor sobe (Nubank, Rocket Money, Monarch).
import { Repeat, TrendingDown, TrendingUp } from 'lucide-react';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { cardSubscriptions, type CardSubscription } from '../../../lib/cardMerchants';
import { getCategoryBadgeClass } from '../../../shared/lib/categoryStyles';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { moduleCard } from '../../../shared/components/ui/ModuleLayout';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

function PriceChange({ item }: { item: CardSubscription }) {
  if (item.previousCents === null) return null;
  const up = item.lastCents > item.previousCents;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 ${up ? 'text-rose-400' : 'text-emerald-400'}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {up ? 'subiu' : 'caiu'} de {brl(item.previousCents)}
    </span>
  );
}

function Subscriptions({ invoices, currentCompetencia }: { invoices: readonly CardStatementInvoice[]; currentCompetencia: string }) {
  const subs = cardSubscriptions(invoices, currentCompetencia);
  const raised = subs.items.filter(i => i.previousCents !== null && i.lastCents > i.previousCents).length;
  return (
    <div className="space-y-2">
      <h2 className="flex items-center gap-2 text-sm font-semibold text-quantum-fg">
        <Repeat className="h-4 w-4 text-violet-400" aria-hidden="true" /> Assinaturas e cobranças que se repetem
      </h2>
      {subs.items.length === 0 ? (
        <p className="text-xs text-quantum-fgMuted">
          Nenhuma cobrança que se repete por enquanto. Ela aparece aqui quando a mesma loja cobra uma vez por fatura, em 2 faturas seguidas.
        </p>
      ) : (
        <>
          <p className="text-sm text-quantum-fg">
            <strong className="font-mono">{brl(subs.monthlyCents)}</strong> por mês
            <span className="text-quantum-fgMuted"> · {brl(subs.yearlyCents)} por ano em {subs.items.length} {subs.items.length === 1 ? 'cobrança' : 'cobranças'}</span>
          </p>
          {raised > 0 && (
            <p className="text-xs text-rose-400">
              {raised === 1 ? '1 cobrança subiu de preço' : `${raised} cobranças subiram de preço`} na última fatura.
            </p>
          )}
          <ul aria-label="Cobranças que se repetem" className="divide-y divide-quantum-border overflow-hidden rounded-xl border border-quantum-border">
            {subs.items.map(item => (
              <li key={item.key} className="flex items-center justify-between gap-3 px-3 py-2.5 text-xs">
                <div className="min-w-0 space-y-0.5">
                  <p className="flex min-w-0 items-center gap-2">
                    <span className="truncate font-medium text-quantum-fg">{item.name}</span>
                    <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-xs font-semibold ${getCategoryBadgeClass(item.category)}`}>{item.category}</span>
                  </p>
                  <p className="flex flex-wrap gap-x-2 text-xs text-quantum-fgMuted">
                    <span>todo dia {item.day} · {item.months} meses seguidos</span>
                    {item.pending && <span>ainda não veio nesta fatura</span>}
                    <PriceChange item={item} />
                  </p>
                </div>
                <span className="shrink-0 font-mono font-semibold text-quantum-fg">{brl(item.lastCents)}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}

interface Props {
  invoices: readonly CardStatementInvoice[];
  currentCompetencia: string;
}

export default function CardSubscriptions({ invoices, currentCompetencia }: Props) {
  return (
    <section aria-label="Assinaturas" className={`${moduleCard} p-4`}>
      <Subscriptions invoices={invoices} currentCompetencia={currentCompetencia} />
    </section>
  );
}
