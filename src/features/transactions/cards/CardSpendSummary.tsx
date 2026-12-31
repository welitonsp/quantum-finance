// Onde o cartão mais gasta, no painel: categorias, lojas e maiores compras da
// última fatura fechada ou de 12 meses. Os números saem de cardSpending.ts, os
// mesmos da aba Gastos, que abre a um toque.
import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChevronRight } from 'lucide-react';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { moduleCard } from '../../../shared/components/ui/ModuleLayout';
import { formatCurrency } from '../../../utils/formatters';
import { getTransactionAbsCentavos, isIncome } from '../../../utils/transactionUtils';
import { invoiceMonthLabel } from '../../../lib/cardCharts';
import { invoicesInPeriod, topMerchants } from '../../../lib/cardMerchants';
import { cardSpending, groupResolver, spendByInvoice, spentInvoices } from '../../../lib/cardSpending';
import type { CardStatementInvoice } from '../../../lib/cardStatement';
import { InvoiceColumns, SpendDonut } from './CardSpendingCharts';
import { REST_COLOR, spendColors, spendIcon } from './spendStyles';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const TOP = 6;
const TOP_LIST = 5;
const REST = 'Demais categorias';

function Ranking({ title, items }: { title: string; items: { id: string; name: string; hint: string; cents: number }[] }) {
  return (
    <section aria-label={title} className={`${moduleCard} p-4 lg:p-5`}>
      <h2 className="text-base font-semibold text-quantum-fg">{title}</h2>
      <ol className="mt-1 divide-y divide-quantum-border">
        {items.map((item, i) => (
          <li key={item.id} className="flex items-center gap-3 py-2.5 text-sm">
            <span aria-hidden="true" className="w-4 shrink-0 text-center text-xs tabular-nums text-quantum-fgMuted">{i + 1}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium text-quantum-fg">{item.name}</span>
              <span className="block text-xs text-quantum-fgMuted">{item.hint}</span>
            </span>
            <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">{brl(item.cents)}</span>
          </li>
        ))}
      </ol>
    </section>
  );
}

export default function CardSpendSummary({ statement, onOpen }: { statement: readonly CardStatementInvoice[]; onOpen: () => void }) {
  const [year, setYear] = useState(false);
  const data = useMemo(() => {
    const invoices = spentInvoices(statement);
    // A fatura aberta ainda tem poucas compras: o retrato vem da última fechada.
    const last = invoices.find(i => i.status !== 'aberta') ?? invoices[0];
    if (!last) return null;
    const months = invoicesInPeriod(invoices, invoices[0]!.competencia, 12);
    const period = year ? months : [last];
    const older = invoices[invoices.indexOf(last) + 1];
    const previous = !year && last.status !== 'aberta' && older && invoicesInPeriod(invoices, last.competencia, 2).includes(older) ? older : null;
    const groupOf = groupResolver(statement);
    return {
      last, months, period, previous,
      spending: cardSpending(period, groupOf, previous),
      colorOf: spendColors(cardSpending(months, groupOf).lines.map(l => l.name)),
      columns: spendByInvoice(months, groupOf),
      shops: topMerchants(period, TOP_LIST).top,
      biggest: period.flatMap(i => i.purchases).filter(tx => !isIncome(tx.type))
        .sort((a, b) => getTransactionAbsCentavos(b) - getTransactionAbsCentavos(a)).slice(0, TOP_LIST),
    };
  }, [statement, year]);

  const openButton = (
    <button type="button" onClick={onOpen} className="inline-flex min-h-11 shrink-0 items-center text-sm font-semibold text-quantum-accent">
      Ver gastos <ChevronRight aria-hidden="true" className="h-4 w-4" />
    </button>
  );
  if (!data) {
    return (
      <section aria-label="Onde você mais gasta" className={`${moduleCard} flex flex-wrap items-center justify-between gap-3 p-4 lg:p-5`}>
        <div>
          <h2 className="text-base font-semibold text-quantum-fg">Onde você mais gasta</h2>
          <p className="text-sm text-quantum-fgMuted">As categorias aparecem quando houver compras neste cartão.</p>
        </div>
        {openButton}
      </section>
    );
  }

  const { last, period, previous, spending, colorOf } = data;
  const lines = spending.lines.filter(l => l.cents > 0);
  const top = lines.slice(0, TOP);
  const rest = lines.slice(TOP).reduce((s, l) => s + l.cents, 0);
  const max = top[0]?.cents ?? 0;
  const periodLabel = year ? `${period.length} ${period.length === 1 ? 'fatura' : 'faturas'}` : `Fatura de ${invoiceMonthLabel(last)}`;

  return (
    <>
      <section aria-label="Onde você mais gasta" className={`${moduleCard} p-4 lg:p-5`}>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
          <div>
            <h2 className="text-base font-semibold text-quantum-fg">Onde você mais gasta</h2>
            <p className="text-xs text-quantum-fgMuted">{periodLabel}{previous && `, comparada com ${invoiceMonthLabel(previous)}`}</p>
          </div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div role="group" aria-label="Período do painel" className="flex rounded-xl border border-quantum-border bg-quantum-bgSecondary p-1">
              {([[false, 'Última fatura'], [true, '12 meses']] as const).map(([id, name]) => (
                <button key={name} type="button" aria-pressed={year === id} onClick={() => setYear(id)}
                  className={`min-h-9 whitespace-nowrap rounded-lg px-3 text-xs font-semibold transition-colors ${year === id ? 'bg-quantum-card text-quantum-fg shadow-sm' : 'text-quantum-fgMuted hover:text-quantum-fg'}`}>
                  {name}
                </button>
              ))}
            </div>
            {openButton}
          </div>
        </div>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:items-center lg:gap-10">
          <SpendDonut
            slices={[...top.map(l => ({ name: l.name, cents: l.cents, color: colorOf(l.name) })), ...(rest > 0 ? [{ name: REST, cents: rest, color: REST_COLOR }] : [])]}
            totalCents={spending.totalCents} caption={periodLabel} onPick={onOpen}
          />
          <ol aria-label="Maiores categorias" className="grid grid-cols-1 gap-x-10 gap-y-4 xl:grid-cols-2">
            {top.map(l => {
              const Icon = spendIcon(l.name);
              const diff = l.previousCents === null ? 0 : l.cents - l.previousCents;
              const Arrow = diff > 0 ? ArrowUpRight : ArrowDownRight;
              return (
                <li key={l.name} className="text-sm">
                  <span className="flex items-baseline justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2 font-medium text-quantum-fg"><Icon aria-hidden="true" className="h-4 w-4 shrink-0 text-quantum-fgMuted" /><span className="truncate">{l.name}</span></span>
                    <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">{brl(l.cents)}</span>
                  </span>
                  <span aria-hidden="true" className="my-1.5 block h-2 overflow-hidden rounded-full bg-quantum-bgSecondary">
                    <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (l.cents / max) * 100)}%`, background: colorOf(l.name) }} />
                  </span>
                  <span className="flex justify-between gap-3 text-xs text-quantum-fgMuted">
                    <span>{l.sharePct}% do gasto</span>
                    {diff !== 0 && <span className="inline-flex items-center gap-0.5 tabular-nums"><Arrow aria-hidden="true" className={`h-3.5 w-3.5 ${diff > 0 ? 'text-rose-400' : 'text-emerald-400'}`} />{brl(Math.abs(diff))} {diff > 0 ? 'a mais' : 'a menos'}</span>}
                  </span>
                </li>
              );
            })}
          </ol>
        </div>
      </section>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 2xl:grid-cols-4">
        <Ranking title="Lojas que mais levaram" items={data.shops.map(s => ({ id: s.key, name: s.name, hint: `${s.count} ${s.count === 1 ? 'compra' : 'compras'}, ${s.sharePct}% do gasto`, cents: s.totalCents }))} />
        <Ranking title="Maiores compras" items={data.biggest.map(tx => ({
          id: tx.id, name: tx.description, hint: `${String(tx.date).slice(8, 10)}/${String(tx.date).slice(5, 7)}, ${tx.category ?? 'Diversos'}`, cents: getTransactionAbsCentavos(tx),
        }))} />
        <section aria-label="Suas faturas" className={`${moduleCard} p-4 lg:col-span-2 lg:p-5`}>
          <h2 className="mb-3 text-base font-semibold text-quantum-fg">Suas faturas</h2>
          <InvoiceColumns label="Valor de cada fatura" months={data.columns} active={new Set(period.map(i => i.competencia))} onPick={onOpen} />
        </section>
      </div>
    </>
  );
}
