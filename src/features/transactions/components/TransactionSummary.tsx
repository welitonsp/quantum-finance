// src/features/transactions/components/TransactionSummary.tsx
// Totais em destaque, junto da busca: um lugar só. Sem filtro, é o resumo do
// período; com filtro, os mesmos cartões passam a mostrar só o que foi encontrado.
import type { ReactNode } from 'react';
import { ListFilter, PiggyBank, Scale, TrendingDown, TrendingUp, type LucideIcon } from 'lucide-react';
import { formatCurrency, formatPercent } from '../../../utils/formatters';
import { calculateTransactionTotalsCents, notSummed } from '../transactionGroupUtils';
import type { Transaction } from '../../../shared/types/transaction';

type Totals = ReturnType<typeof calculateTransactionTotalsCents>;

const brl = (cents: number) => formatCurrency(cents, { cents: true });
const signed = (cents: number) => `${cents > 0 ? '+' : ''}${brl(cents)}`;
const lancamentos = (n: number) => `${n} ${n === 1 ? 'lançamento' : 'lançamentos'}`;

/** Totais em uma frase, para avisos e para a seleção. */
export function totalsText(transactions: Transaction[]): string {
  const t = calculateTransactionTotalsCents(transactions);
  return [
    `Entradas ${brl(t.totalInCents)}`,
    `Saídas ${brl(t.totalOutCents)}`,
    ...(t.investedCents !== 0 ? [`Investido ${brl(t.investedCents)}`] : []),
    `Resultado ${signed(t.netCents)}`,
  ].join(' · ');
}

/** «1,6% das saídas do período»; sem base ou acima do todo (estornos), nada. */
function share(part: number, whole: number, of: string): string | undefined {
  if (part <= 0 || whole <= 0 || part > whole) return undefined;
  const percent = (part / whole) * 100;
  return `${percent < 0.1 ? 'Menos de 0,1%' : formatPercent(percent, 1)} ${of}`;
}

function Tile({ icon: Icon, label, value, tone, detail, note, className = '' }: {
  icon: LucideIcon; label: string; value: string; tone: string; detail?: string | undefined; note?: string | undefined; className?: string;
}) {
  return (
    <div className={`min-w-0 rounded-xl border border-quantum-border bg-quantum-card px-3 py-2 sm:px-4 ${className}`}>
      <dt className="flex items-center gap-2 text-sm font-medium text-quantum-fgMuted">
        <Icon aria-hidden="true" className={`h-4 w-4 shrink-0 ${tone}`} />
        {label}
        {note && <span className="truncate text-xs font-normal max-sm:hidden">{note}</span>}
      </dt>
      <dd className={`mt-1 break-words font-mono text-base font-semibold min-[360px]:text-lg sm:text-2xl ${tone}`}>{value}</dd>
      {detail && <dd className="mt-0.5 text-xs text-quantum-fgMuted max-sm:hidden">{detail}</dd>}
    </div>
  );
}

interface Props {
  /** O que a lista mostra agora. */
  filtered: Transaction[];
  totals: Totals;
  /** Tudo o que há no período da tela, antes do filtro. */
  periodTransactions: Transaction[];
  isFiltered: boolean;
  /** Ainda há histórico no servidor: a soma cobre só o que já foi carregado. */
  partial: boolean;
}

export function TransactionSummary({ filtered, totals, periodTransactions, isFiltered, partial }: Props) {
  // Filtro sem resultado mostra zeros: a caixa de busca não pula enquanto a pessoa digita.
  if (filtered.length === 0 && !isFiltered) return null;
  const period = isFiltered ? calculateTransactionTotalsCents(periodTransactions) : null;
  const { transfers, cardPix, invoices } = notSummed(filtered);
  const outside = [
    ...(transfers.count > 0
      ? [`${transfers.count} ${transfers.count === 1 ? 'transferência entre suas contas' : 'transferências entre suas contas'} (${brl(transfers.cents)})`]
      : []),
    ...(cardPix.count > 0
      ? [`${cardPix.count} ${cardPix.count === 1 ? 'linha' : 'linhas'} de Pix pago com o cartão, que já está na fatura`]
      : []),
    ...(invoices.count > 0
      ? [`${invoices.count} ${invoices.count === 1 ? 'pagamento' : 'pagamentos'} de fatura (${brl(invoices.cents)}), porque as compras do cartão já estão na lista`]
      : []),
  ];
  const hasInvested = totals.investedCents !== 0;
  const title = isFiltered ? 'Resultado do filtro' : 'Resumo do período';
  const count: ReactNode = <span className="font-semibold text-quantum-fg">{lancamentos(filtered.length)}</span>;

  return (
    <section
      aria-label={title}
      className={`min-w-0 space-y-2 border-b border-quantum-border px-4 py-3 md:px-5 ${isFiltered ? 'bg-quantum-accentDim/50' : ''}`}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h2 className="flex items-center gap-2 text-base font-semibold text-quantum-fg">
          {isFiltered && <ListFilter aria-hidden="true" className="h-4 w-4 self-center text-quantum-accent" />}
          {title}
        </h2>
        <p className="text-sm text-quantum-fgMuted">
          {count}{isFiltered && <span> de {periodTransactions.length} no período</span>}
        </p>
      </div>
      <dl className={`grid grid-cols-2 gap-2 sm:gap-3 ${hasInvested ? 'lg:grid-cols-4' : 'sm:grid-cols-3'}`}>
        <Tile
          icon={TrendingUp} label="Entradas" value={brl(totals.totalInCents)} tone="text-quantum-accent"
          detail={period ? share(totals.totalInCents, period.totalInCents, 'das entradas do período') : undefined}
        />
        <Tile
          icon={TrendingDown} label="Saídas" value={brl(totals.totalOutCents)} tone="text-quantum-red"
          detail={period ? share(totals.totalOutCents, period.totalOutCents, 'das saídas do período') : undefined}
        />
        {hasInvested && (
          <Tile icon={PiggyBank} label="Investido" value={brl(totals.investedCents)} tone="text-quantum-fg" detail="Aplicações menos resgates" />
        )}
        <Tile
          icon={Scale} label="Resultado" value={signed(totals.netCents)}
          tone={totals.netCents >= 0 ? 'text-quantum-accent' : 'text-quantum-red'}
          detail={hasInvested ? 'Entradas menos saídas e investido' : undefined}
          note={hasInvested ? undefined : 'entradas menos saídas'}
          className={hasInvested ? '' : 'max-sm:col-span-2 max-sm:flex max-sm:flex-wrap max-sm:items-center max-sm:justify-between max-sm:gap-x-3'}
        />
      </dl>
      {(outside.length > 0 || partial) && (
        <div className="space-y-1 text-xs text-quantum-fgMuted">
          {outside.length > 0 && <p>Fora da soma: {outside.join(' e ')}.</p>}
          {partial && <p>Soma só os lançamentos já carregados. Há mais histórico salvo.</p>}
        </div>
      )}
    </section>
  );
}
