// Retrospectiva do ano e fechamento do mês (aba de Análises). Só lê os
// lançamentos e mostra; não grava nada. Visual de Compras (ModuleLayout).
import { useId, useMemo, useState } from 'react';
import { CalendarRange, PieChart, TrendingDown, TrendingUp, Receipt, Info } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import { formatCurrency } from '../../../utils/formatters';
import { todayLocalISO } from '../../../shared/lib/txDate';
import {
  ModuleEmpty, ModuleSection, SummaryTile, SummaryTiles, moduleCard,
} from '../../../shared/components/ui/ModuleLayout';
import {
  buildMonthReview, buildYearReview, monthName, reviewMonths, reviewYears,
  type CategoryRow, type MonthRow, type PeriodReview,
} from './yearReview';

interface Props {
  transactions: readonly Transaction[];
  /** Hoje (AAAA-MM-DD); só para testes. */
  today?: string;
}

const YEAR_VIEW = 'ano';
const TOP_CATEGORIES = 8;

const brl = (cents: number) => formatCurrency(cents as Centavos, { cents: true });

function signedBrl(cents: number): string {
  if (cents === 0) return brl(0);
  return `${cents > 0 ? '+' : '−'}${brl(Math.abs(cents))}`;
}

function pct(tenths: number): string {
  return `${(tenths / 10).toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;
}

function shortDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

function fullDate(date: string): string {
  return `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}`;
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** "janeiro a novembro de 2026", "março de 2026" ou "jan, mar e abr de 2025". */
function monthsLabel(months: readonly string[]): string {
  if (months.length === 0) return '';
  const year = months[months.length - 1]!.slice(0, 4);
  const sameYear = months.every(m => m.startsWith(year));
  if (months.length === 1) return `${monthName(months[0]!)} de ${months[0]!.slice(0, 4)}`;
  const consecutive = months.every((m, i) => i === 0 || Number(m.slice(5, 7)) === Number(months[i - 1]!.slice(5, 7)) + 1);
  if (sameYear && consecutive) return `${monthName(months[0]!)} a ${monthName(months[months.length - 1]!)} de ${year}`;
  const names = months.map(m => sameYear ? monthName(m).slice(0, 3) : `${monthName(m).slice(0, 3)}/${m.slice(2, 4)}`);
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}` : names[0]!;
  return sameYear ? `${list} de ${year}` : list;
}

function compareName(review: PeriodReview): string {
  if (!review.compare) return '';
  return review.compare.kind === 'previousYear'
    ? `os mesmos meses de ${review.compare.months[0]!.slice(0, 4)}`
    : `a média de ${monthsLabel(review.compare.months)}`;
}

function DeltaText({ delta, goodWhenDown }: { delta: number; goodWhenDown: boolean }) {
  const good = goodWhenDown ? delta < 0 : delta > 0;
  const tone = delta === 0 ? 'text-quantum-fgMuted' : good ? 'text-green-400' : 'text-red-400';
  return <span className={`tabular-nums ${tone}`}>{signedBrl(delta)}</span>;
}

function MonthBars({ rows, max }: { rows: readonly MonthRow[]; max: number }) {
  return (
    <ol className="space-y-3" aria-label="Mês a mês">
      {rows.map(row => {
        const inRed = row.status === 'closed' && row.balanceCents < 0;
        const note = row.status === 'open' ? 'em andamento' : row.status === 'empty' ? 'sem lançamentos' : null;
        return (
          <li key={row.month} className={note ? 'opacity-60' : ''}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
              <span className="font-medium text-quantum-fg">
                {cap(monthName(row.month))}
                {inRed && <span className="ml-2 rounded-md bg-red-500/10 px-1.5 py-0.5 text-xs font-semibold text-red-400">no vermelho</span>}
                {note && <span className="ml-2 text-xs text-quantum-fgMuted">{note}</span>}
              </span>
              {!note && (
                <span className={`font-mono font-semibold tabular-nums ${row.balanceCents < 0 ? 'text-red-400' : 'text-green-400'}`}>
                  {signedBrl(row.balanceCents)}
                </span>
              )}
            </div>
            {!note && (
              <div className="mt-1.5 space-y-1" aria-hidden="true">
                <div className="h-2 rounded bg-quantum-bgSecondary">
                  <div className="h-full rounded bg-green-500/70" style={{ width: `${max > 0 ? Math.max(1, (row.incomeCents / max) * 100) : 0}%` }} />
                </div>
                <div className="h-2 rounded bg-quantum-bgSecondary">
                  <div className="h-full rounded bg-red-500/70" style={{ width: `${max > 0 ? Math.max(1, (row.expenseCents / max) * 100) : 0}%` }} />
                </div>
              </div>
            )}
            {!note && (
              <p className="sr-only">Entrou {brl(row.incomeCents)}, saiu {brl(row.expenseCents)}.</p>
            )}
          </li>
        );
      })}
    </ol>
  );
}

function CategoryList({ items, max, hasCompare }: { items: readonly CategoryRow[]; max: number; hasCompare: boolean }) {
  return (
    <ol className="space-y-3">
      {items.map(item => (
        <li key={item.category}>
          <div className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 break-words font-medium text-quantum-fg">{item.category}</span>
            <span className="shrink-0 font-mono font-semibold tabular-nums text-quantum-fg">
              {brl(item.cents)}
              <span className="ml-2 inline-block w-12 text-right font-sans font-normal text-quantum-fgMuted">{pct(item.shareTenths)}</span>
            </span>
          </div>
          <div aria-hidden="true" className="mt-1.5 h-2.5 rounded bg-quantum-bgSecondary">
            <div className="h-full rounded bg-quantum-accent" style={{ width: `${max > 0 ? Math.max(1, (item.cents / max) * 100) : 0}%` }} />
          </div>
          {(item.invoiceWithoutDetail || (hasCompare && item.deltaCents !== null && item.deltaCents !== 0)) && (
            <p className="mt-1 text-xs text-quantum-fgMuted">
              {item.invoiceWithoutDetail && 'Fatura paga sem as compras do cartão lançadas. '}
              {hasCompare && item.deltaCents !== null && item.deltaCents !== 0 && (
                <>Na comparação: <DeltaText delta={item.deltaCents} goodWhenDown /></>
              )}
            </p>
          )}
        </li>
      ))}
    </ol>
  );
}

function ChangeList({ title, items, icon: Icon, tone }: {
  title: string; items: readonly CategoryRow[]; icon: typeof TrendingUp; tone: string;
}) {
  if (items.length === 0) return null;
  return (
    <div className="min-w-0">
      <h3 className="flex items-center gap-2 text-xs font-semibold text-quantum-fgMuted">
        <Icon aria-hidden="true" className={`h-4 w-4 ${tone}`} />{title}
      </h3>
      <ul className="mt-2 space-y-2">
        {items.map(item => (
          <li key={item.category} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="min-w-0 break-words text-quantum-fg">{item.category}</span>
            <DeltaText delta={item.deltaCents ?? 0} goodWhenDown />
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function YearReviewPanel({ transactions, today: todayProp }: Props) {
  const today = todayProp ?? todayLocalISO();
  const years = useMemo(() => reviewYears(transactions, today), [transactions, today]);
  const [year, setYear] = useState<string | null>(null);
  const [view, setView] = useState<string>(YEAR_VIEW);
  const yearId = useId();
  const viewId = useId();

  const selectedYear = year && years.includes(year) ? year : years[0] ?? null;
  const months = useMemo(
    () => (selectedYear ? reviewMonths(transactions, selectedYear, today) : []),
    [transactions, selectedYear, today],
  );
  const selectedView = view === YEAR_VIEW || months.includes(view) ? view : YEAR_VIEW;

  const review = useMemo(() => {
    if (!selectedYear) return null;
    return selectedView === YEAR_VIEW
      ? buildYearReview(transactions, selectedYear, today)
      : buildMonthReview(transactions, selectedView, today);
  }, [transactions, selectedYear, selectedView, today]);

  if (!selectedYear || !review) {
    return (
      <div className={`${moduleCard} p-4`}>
        <ModuleEmpty icon={CalendarRange} message="Ainda não há um mês fechado para a retrospectiva." hint="Ela aparece quando um mês com lançamentos terminar." />
      </div>
    );
  }

  const isYear = review.kind === 'year';
  const periodText = isYear ? monthsLabel(review.months) : monthsLabel([review.period]);
  const compareText = compareName(review);
  const closedRows = review.monthRows.filter(r => r.status === 'closed');
  const maxMonth = Math.max(0, ...closedRows.flatMap(r => [r.incomeCents, r.expenseCents]));
  const topCats = review.categories.filter(c => c.cents > 0);
  const maxCat = topCats[0]?.cents ?? 0;
  const openMonth = review.monthRows.find(r => r.status === 'open') ?? null;
  // Meses vazios antes do primeiro lançamento do ano não aparecem na lista.
  const firstData = review.monthRows.findIndex(r => r.status !== 'empty');
  const listedRows = firstData < 0 ? [] : review.monthRows.slice(firstData);
  const positive = review.balanceCents >= 0;

  let headline: string;
  if (isYear) {
    headline = review.monthsInRed === 0
      ? `Entrou mais do que saiu em todos os ${review.months.length} meses.`
      : `Saiu mais do que entrou em ${review.monthsInRed} de ${review.months.length} ${review.months.length === 1 ? 'mês' : 'meses'}.`;
  } else {
    headline = positive
      ? `${cap(monthName(review.period))} fechou com ${brl(review.balanceCents)} de sobra.`
      : `${cap(monthName(review.period))} fechou com ${brl(-review.balanceCents)} a mais de saída do que de entrada.`;
  }

  return (
    <div className="space-y-4" data-testid="year-review">
      <div className={`${moduleCard} p-4 space-y-3`}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={yearId} className="text-xs text-quantum-fgMuted">Ano</label>
            <select
              id={yearId}
              value={selectedYear}
              onChange={e => { setYear(e.target.value); setView(YEAR_VIEW); }}
              className="min-h-11 rounded-lg border border-quantum-border bg-quantum-bg px-3 text-sm font-semibold text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
            >
              {years.map(y => <option key={y} value={y}>{y}</option>)}
            </select>
          </div>
          <div className="flex min-w-0 flex-col gap-1">
            <label htmlFor={viewId} className="text-xs text-quantum-fgMuted">Período</label>
            <select
              id={viewId}
              value={selectedView}
              onChange={e => setView(e.target.value)}
              className="min-h-11 rounded-lg border border-quantum-border bg-quantum-bg px-3 text-sm font-semibold text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
            >
              <option value={YEAR_VIEW}>Ano inteiro</option>
              {months.map(m => <option key={m} value={m}>{cap(monthName(m))}</option>)}
            </select>
          </div>
        </div>
        <div>
          <h2 className="text-sm font-semibold text-quantum-fg">{headline}</h2>
          <p className="text-xs text-quantum-fgMuted">
            {isYear ? `Conta de ${periodText}, só com meses já fechados.` : `Fechamento de ${periodText}.`}
            {compareText && ` Comparado com ${compareText}.`}
          </p>
        </div>
        {review.lastEntryDate && isYear && openMonth && (
          <p role="status" className="flex items-start gap-2 text-xs text-quantum-fgMuted">
            <Info aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              Os lançamentos vão até {fullDate(review.lastEntryDate)}.{' '}
              {cap(monthName(openMonth.month))} fica fora da conta até o mês fechar. Importe os extratos para ele entrar completo.
            </span>
          </p>
        )}
      </div>

      <SummaryTiles columns={3}>
        <SummaryTile
          label="Entrou"
          value={brl(review.incomeCents)}
          mono
          tone="green"
          hint={review.compare ? <>Comparação: {brl(review.compare.incomeCents)}</> : undefined}
        />
        <SummaryTile
          label="Saiu"
          value={brl(review.expenseCents)}
          mono
          tone="red"
          hint={review.compare ? <>Comparação: {brl(review.compare.expenseCents)}</> : undefined}
        />
        <SummaryTile
          label={positive ? 'Sobrou' : 'Faltou'}
          value={brl(Math.abs(review.balanceCents))}
          mono
          tone={positive ? 'green' : 'red'}
          wideOnMobile
          hint={review.savingsTenths !== null
            ? positive ? `${pct(review.savingsTenths)} do que entrou` : `${pct(-review.savingsTenths)} além do que entrou`
            : undefined}
        />
      </SummaryTiles>

      {review.compare && (
        <p className="text-xs text-quantum-fgMuted">
          Sobra na comparação: <DeltaText delta={review.compare.balanceCents} goodWhenDown={false} />.
          {' '}Diferença: <DeltaText delta={review.balanceCents - review.compare.balanceCents} goodWhenDown={false} />.
        </p>
      )}

      {isYear && (
        <ModuleSection
          title="Mês a mês"
          description="Verde é o que entrou, vermelho é o que saiu."
          icon={CalendarRange}
        >
          <MonthBars rows={listedRows} max={maxMonth} />
          {review.bestMonth && review.worstMonth && review.bestMonth.month !== review.worstMonth.month && (
            <p className="text-xs text-quantum-fgMuted">
              Melhor mês: {monthName(review.bestMonth.month)} ({signedBrl(review.bestMonth.balanceCents)}).
              {' '}Mês mais pesado: {monthName(review.worstMonth.month)} ({signedBrl(review.worstMonth.balanceCents)}).
            </p>
          )}
        </ModuleSection>
      )}

      {(review.grew.length > 0 || review.dropped.length > 0) && (
        <ModuleSection
          title="O que mais mudou"
          description={`Gasto por categoria em relação a ${compareText}.`}
          icon={TrendingUp}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <ChangeList title="Subiu" items={review.grew} icon={TrendingUp} tone="text-red-400" />
            <ChangeList title="Caiu" items={review.dropped} icon={TrendingDown} tone="text-green-400" />
          </div>
        </ModuleSection>
      )}

      <ModuleSection
        title="Para onde foi o dinheiro"
        description={`Saídas de ${periodText} por categoria.`}
        icon={PieChart}
      >
        {topCats.length > 0 ? (
          <>
            <CategoryList items={topCats.slice(0, TOP_CATEGORIES)} max={maxCat} hasCompare={review.compare !== null} />
            {topCats.length > TOP_CATEGORIES && (
              <details>
                <summary className="min-h-11 cursor-pointer py-3 text-sm font-semibold text-quantum-accent">
                  Ver as outras categorias ({topCats.length - TOP_CATEGORIES})
                </summary>
                <CategoryList items={topCats.slice(TOP_CATEGORIES)} max={maxCat} hasCompare={review.compare !== null} />
              </details>
            )}
          </>
        ) : (
          <p className="text-sm text-quantum-fgMuted">Nenhuma saída neste período.</p>
        )}
      </ModuleSection>

      {review.biggest.length > 0 && (
        <ModuleSection
          title="Maiores gastos de uma vez"
          description="Sem contar pagamento de fatura."
          icon={Receipt}
        >
          <ol className="divide-y divide-quantum-border">
            {review.biggest.map(item => (
              <li key={item.id} className="flex items-baseline justify-between gap-3 py-2 text-sm first:pt-0 last:pb-0">
                <span className="min-w-0">
                  <span className="block break-words text-quantum-fg">{item.description}</span>
                  <span className="text-xs text-quantum-fgMuted">{shortDate(item.date)} · {item.category}</span>
                </span>
                <span className="shrink-0 font-mono font-semibold tabular-nums text-quantum-fg">{brl(item.cents)}</span>
              </li>
            ))}
          </ol>
        </ModuleSection>
      )}
    </div>
  );
}
