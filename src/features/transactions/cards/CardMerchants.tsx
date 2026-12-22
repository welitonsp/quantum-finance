// src/features/transactions/cards/CardMerchants.tsx
// Assinaturas e lojas (lote E): cobranças que se repetem no cartão, com o
// custo por mês e por ano e aviso quando o valor sobe (Nubank, Rocket Money,
// Monarch), e as lojas onde mais se gasta, com pequenos gastos de até
// R$ 30,00 (Itaú Controle de Gastos, Monarch).
import { useState } from 'react';
import { Coffee, Repeat, Store, TrendingDown, TrendingUp } from 'lucide-react';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { cardSubscriptions, invoicesInPeriod, topMerchants, type CardSubscription } from '../../../lib/cardMerchants';
import { getCategoryBadgeClass } from '../../../shared/lib/categoryStyles';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));

const PERIODS = [3, 12] as const;
type Period = (typeof PERIODS)[number];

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
      <h5 className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fg">
        <Repeat className="h-3.5 w-3.5 text-violet-400" aria-hidden="true" /> Assinaturas e cobranças que se repetem
      </h5>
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
                    <span className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[11px] font-semibold ${getCategoryBadgeClass(item.category)}`}>{item.category}</span>
                  </p>
                  <p className="flex flex-wrap gap-x-2 text-[11px] text-quantum-fgMuted">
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

function Merchants({ invoices, currentCompetencia }: { invoices: readonly CardStatementInvoice[]; currentCompetencia: string }) {
  const [period, setPeriod] = useState<Period>(3);
  const ranking = topMerchants(invoicesInPeriod(invoices, currentCompetencia, period));
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h5 className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fg">
          <Store className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" /> Onde você mais gasta
        </h5>
        <div role="group" aria-label="Período das lojas" className="flex rounded-lg border border-quantum-border p-0.5">
          {PERIODS.map(p => (
            <button
              key={p}
              type="button"
              aria-pressed={period === p}
              onClick={() => setPeriod(p)}
              className={`min-h-9 rounded-md px-2.5 text-xs font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent ${
                period === p ? 'bg-quantum-cardHover text-quantum-fg' : 'text-quantum-fgMuted hover:text-quantum-fg'
              }`}
            >
              {p} meses
            </button>
          ))}
        </div>
      </div>
      {ranking.top.length === 0 ? (
        <p className="text-xs text-quantum-fgMuted">Sem compras no período.</p>
      ) : (
        <>
          <ol aria-label="Lojas onde você mais gasta" className="divide-y divide-quantum-border overflow-hidden rounded-xl border border-quantum-border">
            {ranking.top.map((line, i) => (
              <li key={line.key} className="space-y-1.5 px-3 py-2.5 text-xs">
                <p className="flex items-center justify-between gap-3">
                  <span className="flex min-w-0 items-center gap-2">
                    <span className="w-4 shrink-0 text-right font-mono text-quantum-fgMuted">{i + 1}</span>
                    <span className="truncate font-medium text-quantum-fg">{line.name}</span>
                  </span>
                  <span className="flex shrink-0 items-center gap-2">
                    <span className="font-mono font-semibold text-quantum-fg">{brl(line.totalCents)}</span>
                    <span className="w-9 text-right font-mono text-quantum-fgMuted">{line.sharePct}%</span>
                  </span>
                </p>
                <span className="ml-6 block h-1.5 rounded-full bg-quantum-bg" aria-hidden="true">
                  <span className="block h-1.5 rounded-full bg-blue-500" style={{ width: `${Math.max(line.sharePct, 2)}%` }} />
                </span>
                <p className="ml-6 text-[11px] text-quantum-fgMuted">
                  {line.count} {line.count === 1 ? 'compra' : 'compras'} · média {brl(line.averageCents)}
                </p>
              </li>
            ))}
          </ol>
          <p className="text-[11px] text-quantum-fgMuted">
            {ranking.merchantCount} {ranking.merchantCount === 1 ? 'loja' : 'lojas'} no período, total {brl(ranking.totalCents)}.
          </p>
          {ranking.small.count > 0 && (
            <p className="flex items-start gap-1.5 rounded-lg border border-amber-500/20 bg-amber-500/10 px-3 py-2 text-xs text-quantum-fg">
              <Coffee className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" aria-hidden="true" />
              <span>
                Pequenos gastos de até {brl(ranking.small.limitCents)}: {ranking.small.count} {ranking.small.count === 1 ? 'compra soma' : 'compras somam'}{' '}
                <strong className="font-mono">{brl(ranking.small.totalCents)}</strong>, {ranking.small.sharePct}% do que foi gasto.
              </span>
            </p>
          )}
        </>
      )}
    </div>
  );
}

interface Props {
  invoices: readonly CardStatementInvoice[];
  currentCompetencia: string;
}

export default function CardMerchants({ invoices, currentCompetencia }: Props) {
  return (
    <section aria-label="Assinaturas e lojas" className="space-y-4 rounded-xl border border-quantum-border bg-quantum-card p-4">
      <h4 className="flex items-center gap-2 text-sm font-semibold text-quantum-fg">
        <Store className="h-4 w-4 text-blue-400" aria-hidden="true" /> Assinaturas e lojas
      </h4>
      <Subscriptions invoices={invoices} currentCompetencia={currentCompetencia} />
      <div className="border-t border-quantum-border" aria-hidden="true" />
      <Merchants invoices={invoices} currentCompetencia={currentCompetencia} />
    </section>
  );
}
