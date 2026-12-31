// Próximas faturas: quanto cada uma já tem comprometido e quais compras
// parceladas ainda vão cair. Só leitura; as parcelas saem de cardInstallments.ts.
import { useState } from 'react';
import type { CreditCardWithMetrics } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { moduleCard } from '../../../shared/components/ui/ModuleLayout';
import { formatCompactCurrency, formatCurrency } from '../../../utils/formatters';
import { invoiceMonthLabel, valueTicks } from '../../../lib/cardCharts';
import { invoiceDueDateISO } from '../../../lib/cardProjection';
import type { OpenInstallment, UpcomingInvoice } from '../../../lib/cardInstallments';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const MAX_MONTHS = 12;
const FIRST_ROWS = 6;
const HEIGHT = 'h-40 lg:h-52';
const LAUNCHED = 'var(--q-accent)';
const PLANNED = 'color-mix(in srgb, var(--q-accent) 45%, var(--q-card))';

interface Props {
  card: CreditCardWithMetrics;
  invoices: readonly UpcomingInvoice[];
  installments: readonly OpenInstallment[];
}

export default function CardInstallments({ card, invoices, installments }: Props) {
  const [chosen, setChosen] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const label = (competencia: string) => {
    const due = invoiceDueDateISO(competencia, card.closingDay, card.dueDay);
    return invoiceMonthLabel({ dueDateISO: due, closingDateISO: due });
  };
  const months = invoices.slice(0, MAX_MONTHS);
  const later = invoices.slice(MAX_MONTHS).reduce((s, i) => s + i.totalCents, 0);
  const ticks = valueTicks(Math.max(0, ...months.map(m => m.totalCents)));
  const top = ticks[ticks.length - 1]!;
  const at = (cents: number) => `${(cents / top) * 100}%`;

  const month = months.some(m => m.competencia === chosen) ? chosen : null;
  const rows = month
    ? installments.flatMap(item => item.due.filter(d => d.competencia === month).map(d => ({ item, index: d.index, cents: d.cents as number })))
      .sort((a, b) => b.cents - a.cents)
    : installments.map(item => ({ item, index: item.billedIndex, cents: item.remainingCents as number }));
  const shown = all ? rows : rows.slice(0, FIRST_ROWS);
  const total = rows.reduce((s, r) => s + r.cents, 0);

  return (
    <>
      <section aria-label="Próximas faturas" className={`${moduleCard} p-4 lg:p-5`}>
        <h2 className="text-base font-semibold text-quantum-fg">Próximas faturas</h2>
        <p className="mt-0.5 text-xs text-quantum-fgMuted">O que já está comprometido em cada mês de vencimento. Toque num mês para ver as parcelas dele.</p>
        {months.length === 0 ? (
          <p className="py-8 text-sm text-quantum-fgMuted">Nada comprometido nas próximas faturas.</p>
        ) : (
          <>
            <p className="mt-4 flex flex-wrap gap-x-4 gap-y-1 text-xs text-quantum-fgMuted">
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: LAUNCHED }} /> Já lançado</span>
              <span className="inline-flex items-center gap-1.5"><span aria-hidden="true" className="h-2.5 w-2.5 rounded-sm" style={{ background: PLANNED }} /> Parcelas que vão cair</span>
            </p>
            <div className="mt-5 flex gap-2">
              <div aria-hidden="true" className={`relative ${HEIGHT} w-12 shrink-0 text-right text-[11px] tabular-nums text-quantum-fgMuted`}>
                {ticks.map(t => (
                  <span key={t} className="absolute right-0 translate-y-1/2 whitespace-nowrap leading-none" style={{ bottom: at(t) }}>{formatCompactCurrency(fromCentavos(t))}</span>
                ))}
              </div>
              <div className="relative min-w-0 flex-1">
                <div aria-hidden="true" className={`pointer-events-none absolute inset-x-0 top-0 ${HEIGHT}`}>
                  {ticks.map(t => <span key={t} className="absolute inset-x-0 border-t border-quantum-border" style={{ bottom: at(t) }} />)}
                </div>
                <div role="group" aria-label="Comprometido por fatura" className="relative flex items-end gap-0.5 sm:gap-2">
                  {months.map(m => {
                    const name = label(m.competencia);
                    const cents = m.totalCents;
                    const dim = month !== null && month !== m.competencia;
                    return (
                      <button
                        key={m.competencia}
                        type="button"
                        aria-pressed={month === m.competencia}
                        aria-label={`Fatura de ${name}: ${brl(cents)}`}
                        title={`${name}: ${brl(cents)}`}
                        onClick={() => { setChosen(month === m.competencia ? null : m.competencia); setAll(false); }}
                        className="flex min-w-0 flex-1 flex-col items-center gap-1.5 rounded-lg"
                      >
                        <span className={`flex ${HEIGHT} w-full flex-col items-center justify-end gap-0.5 transition-opacity ${dim ? 'opacity-40' : ''}`}>
                          {m.plannedCents > 0 && <span className="block w-full max-w-6 rounded-t lg:max-w-10" style={{ height: `max(3px, ${at(m.plannedCents)})`, background: PLANNED }} />}
                          {m.launchedCents > 0 && <span className={`block w-full max-w-6 lg:max-w-10 ${m.plannedCents > 0 ? '' : 'rounded-t'}`} style={{ height: `max(3px, ${at(m.launchedCents)})`, background: LAUNCHED }} />}
                        </span>
                        <span className={`text-xs ${month === m.competencia ? 'font-semibold text-quantum-fg' : 'text-quantum-fgMuted'}`}>{name.slice(0, 3)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
            {later > 0 && <p className="mt-3 text-xs text-quantum-fgMuted">Depois disso ainda faltam {brl(later)}.</p>}
            <details className="mt-3 border-t border-quantum-border pt-1">
              <summary className="cursor-pointer rounded-lg px-2 py-2.5 text-xs font-semibold text-quantum-fg">Ver valores</summary>
              <table className="w-full text-left text-xs tabular-nums text-quantum-fg">
                <caption className="sr-only">Comprometido em cada fatura</caption>
                <thead className="text-quantum-fgMuted">
                  <tr><th scope="col" className="py-1.5">Vence em</th><th scope="col" className="py-1.5 text-right">Já lançado</th><th scope="col" className="py-1.5 text-right">Parcelas</th></tr>
                </thead>
                <tbody>
                  {invoices.map(m => (
                    <tr key={m.competencia}><td className="py-1">{label(m.competencia)}</td><td className="py-1 text-right">{brl(m.launchedCents)}</td><td className="py-1 text-right">{brl(m.plannedCents)}</td></tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
      </section>

      <section aria-label="Compras parceladas" className={`${moduleCard} p-4 lg:p-5`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-quantum-fg">{month ? `Parcelas de ${label(month)}` : 'Compras parceladas'}</h2>
            <p className="mt-0.5 text-xs text-quantum-fgMuted">
              {rows.length === 0 ? 'Lidas das faturas que você importa.' : `${rows.length} ${rows.length === 1 ? 'compra' : 'compras'}, ${month ? 'somando' : 'faltam'} ${brl(total)}`}
            </p>
          </div>
          {month && <button type="button" onClick={() => { setChosen(null); setAll(false); }} className="min-h-11 shrink-0 text-sm font-semibold text-quantum-accent">Ver todas</button>}
        </div>
        {rows.length === 0 ? (
          <p className="py-8 text-sm text-quantum-fgMuted">{month ? 'Nenhuma parcela nesta fatura.' : 'Nenhuma parcela por vir. Quando uma fatura importada trouxer compras parceladas, elas aparecem aqui.'}</p>
        ) : (
          <ul aria-label="Parcelas por vir" className="mt-2 divide-y divide-quantum-border">
            {shown.map(({ item, index, cents }) => (
              <li key={item.id} className="py-3 text-sm">
                <div className="flex items-baseline justify-between gap-3">
                  <span className="min-w-0 truncate font-medium text-quantum-fg">{item.store}</span>
                  <span className="shrink-0 font-semibold tabular-nums text-quantum-fg">{brl(cents)}</span>
                </div>
                <span aria-hidden="true" className="my-1.5 block h-1.5 overflow-hidden rounded-full bg-quantum-bgSecondary">
                  <span className="block h-full rounded-full bg-quantum-accent" style={{ width: `${(item.billedIndex / item.count) * 100}%` }} />
                </span>
                <div className="flex justify-between gap-3 text-xs text-quantum-fgMuted">
                  <span>{month ? `Parcela ${index} de ${item.count}` : `${item.billedIndex} de ${item.count} já ${item.billedIndex === 1 ? 'cobrada' : 'cobradas'}`}</span>
                  <span className="tabular-nums">{month ? '' : `${item.due.length} × ${brl(item.due[0]!.cents)}, `}até {label(item.due[item.due.length - 1]!.competencia)}</span>
                </div>
              </li>
            ))}
          </ul>
        )}
        {rows.length > shown.length && (
          <button type="button" onClick={() => setAll(true)} className="min-h-11 w-full text-sm font-semibold text-quantum-accent">Ver as {rows.length} compras</button>
        )}
      </section>
    </>
  );
}
