// src/features/transactions/cards/CardInvoiceBreakdown.tsx
// Raio-X da fatura (lote A): para onde foi o dinheiro desta fatura, por
// categoria, comparado com a fatura anterior e com a média das anteriores.
// Um toque na categoria abre as compras dela.
import { useState } from 'react';
import { ChevronDown, ScanSearch, TrendingDown, TrendingUp } from 'lucide-react';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { changePct, invoiceBreakdown, type CategoryLine } from '../../../lib/cardInsights';
import { getCategoryBadgeClass } from '../../../shared/lib/categoryStyles';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionAbsCentavos, isIncome } from '../../../utils/transactionUtils';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

// Cor da barra por categoria (classes escritas por inteiro para o Tailwind gerar).
const BAR: Record<string, string> = {
  'Alimentação': 'bg-amber-400',
  'Restaurantes': 'bg-orange-400',
  'Transporte': 'bg-blue-400',
  'Assinaturas': 'bg-cyan-400',
  'Saúde': 'bg-rose-400',
  'Moradia': 'bg-orange-400',
  'Educação': 'bg-indigo-400',
  'Lazer': 'bg-pink-400',
  'Vestuário': 'bg-purple-400',
  'Impostos/Taxas': 'bg-red-400',
  'Tarifas Bancárias': 'bg-red-400',
};
const barClass = (category: string) => BAR[category] ?? 'bg-slate-400';

/** "R$ 120,00 a mais que a anterior (+15%)" — gasto que sobe em vermelho, que cai em verde. */
function Change({ value, base, label }: { value: number; base: number | null; label: string }) {
  if (base === null) return null;
  const diff = value - base;
  if (diff === 0) return <span className="text-quantum-fgMuted">igual à {label}</span>;
  const pct = changePct(value, base);
  const up = diff > 0;
  const Icon = up ? TrendingUp : TrendingDown;
  return (
    <span className={`inline-flex items-center gap-1 ${up ? 'text-rose-400' : 'text-emerald-400'}`}>
      <Icon className="h-3 w-3 shrink-0" aria-hidden="true" />
      {brl(Math.abs(diff))} {up ? 'a mais' : 'a menos'} que a {label}{pct !== null ? ` (${up ? '+' : ''}${pct}%)` : ''}
    </span>
  );
}

function CategoryRow({ line, open, onToggle }: { line: CategoryLine; open: boolean; onToggle: () => void }) {
  const panelId = `raio-x-${line.category.replace(/\W+/g, '-')}`;
  return (
    <li>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={onToggle}
        className="flex min-h-11 w-full flex-col gap-1.5 px-3 py-2.5 text-left transition-colors hover:bg-quantum-cardHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
      >
        <span className="flex w-full items-center justify-between gap-3 text-xs">
          <span className="flex min-w-0 items-center gap-2">
            <span className={`truncate rounded-md border px-1.5 py-0.5 font-semibold ${getCategoryBadgeClass(line.category)}`}>{line.category}</span>
            <span className="shrink-0 text-quantum-fgMuted">{line.count} {line.count === 1 ? 'compra' : 'compras'}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <span className="font-mono font-semibold text-quantum-fg">{brl(line.cents)}</span>
            <span className="w-9 text-right font-mono text-quantum-fgMuted">{line.sharePct}%</span>
            <ChevronDown className={`h-3.5 w-3.5 text-quantum-fgMuted transition-transform ${open ? 'rotate-180' : ''}`} aria-hidden="true" />
          </span>
        </span>
        <span className="block h-2 w-full rounded-full bg-quantum-bg" aria-hidden="true">
          <span className={`block h-2 rounded-full ${barClass(line.category)}`} style={{ width: `${Math.max(line.sharePct, line.cents > 0 ? 2 : 0)}%` }} />
        </span>
        {(line.previousCents !== null || line.averageCents !== null) && (
          <span className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px]">
            <Change value={line.cents} base={line.previousCents} label="anterior" />
            {line.averageCents !== null && line.averageCents > 0 && (
              <span className="text-quantum-fgMuted">média {brl(line.averageCents)}</span>
            )}
          </span>
        )}
      </button>
      {open && (
        <ul id={panelId} aria-label={`Compras de ${line.category}`} className="mx-3 mb-2.5 divide-y divide-quantum-border rounded-lg border border-quantum-border bg-quantum-bg/60">
          {line.purchases.map(tx => {
            const credit = isIncome(tx.type);
            return (
              <li key={tx.id} className="flex items-center justify-between gap-3 px-2.5 py-1.5 text-xs">
                <span className="min-w-0 truncate text-quantum-fg">
                  <span className="text-quantum-fgMuted">{diaMes(String(tx.date))}</span> {tx.description}
                </span>
                <span className={`shrink-0 font-mono ${credit ? 'text-emerald-400' : 'text-quantum-fg'}`}>
                  {credit ? '−' : ''}{brl(getTransactionAbsCentavos(tx))}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

interface Props {
  invoices: readonly CardStatementInvoice[];
  selected: CardStatementInvoice;
  title: string;
}

export default function CardInvoiceBreakdown({ invoices, selected, title }: Props) {
  const [openCategory, setOpenCategory] = useState<string | null>(null);
  const data = invoiceBreakdown(invoices, selected);
  const hasData = data.categories.length > 0;

  return (
    <section aria-label="Raio-X da fatura" className="space-y-3 rounded-xl border border-quantum-border bg-quantum-card p-4">
      <div className="flex items-start justify-between gap-2">
        <h4 className="flex items-center gap-2 text-sm font-semibold text-quantum-fg">
          <ScanSearch className="h-4 w-4 text-blue-400" aria-hidden="true" /> Raio-X da fatura
        </h4>
        <span className="text-xs text-quantum-fgMuted">{title}</span>
      </div>

      {!hasData ? (
        <p className="text-xs text-quantum-fgMuted">
          Sem compras nesta fatura. Importe o PDF da fatura em Importar, escolhendo o cartão em "Onde lançar", e as categorias aparecem aqui.
        </p>
      ) : (
        <>
          <div className="space-y-0.5">
            <p className="text-sm text-quantum-fg">
              Total <strong className="font-mono">{brl(data.totalCents)}</strong>
              <span className="text-quantum-fgMuted"> em {data.categories.length} {data.categories.length === 1 ? 'categoria' : 'categorias'}</span>
            </p>
            <p className="flex flex-wrap gap-x-3 text-xs">
              <Change value={data.totalCents} base={data.previousTotalCents} label="fatura anterior" />
              {data.averageTotalCents !== null && (
                <span className="text-quantum-fgMuted">
                  média das {data.averageOf === 1 ? 'última fatura' : `últimas ${data.averageOf}`}: {brl(data.averageTotalCents)}
                </span>
              )}
            </p>
          </div>
          <ul aria-label="Categorias da fatura" className="divide-y divide-quantum-border overflow-hidden rounded-xl border border-quantum-border">
            {data.categories.map(line => (
              <CategoryRow
                key={line.category}
                line={line}
                open={openCategory === line.category}
                onToggle={() => setOpenCategory(c => (c === line.category ? null : line.category))}
              />
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
