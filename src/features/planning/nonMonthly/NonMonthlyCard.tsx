// Cartão "Gastos que não vêm todo mês" no Planejamento. Só lê o histórico e
// mostra; não grava nada. Visual de Compras (ModuleLayout).
import { useMemo } from 'react';
import { CalendarClock } from 'lucide-react';
import type { Transaction } from '../../../shared/types/transaction';
import type { Centavos } from '../../../shared/types/money';
import { formatCurrency } from '../../../utils/formatters';
import { ModuleSection } from '../../../shared/components/ui/ModuleLayout';
import { buildNonMonthly } from './nonMonthly';

interface Props {
  transactions: readonly Transaction[];
  /** Hoje (AAAA-MM-DD). */
  todayISO: string;
}

const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const ITEM_ROWS = 5;

const brl = (cents: number) => formatCurrency(cents as Centavos, { cents: true });

function monthName(month: string): string {
  return MONTHS[Number(month.slice(5, 7)) - 1] ?? month;
}

function shortMonth(month: string): string {
  return `${monthName(month).slice(0, 3)}/${month.slice(2, 4)}`;
}

function cap(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function joinNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} e ${names[names.length - 1]}`;
}

export default function NonMonthlyCard({ transactions, todayISO }: Props) {
  const result = useMemo(() => buildNonMonthly(transactions, todayISO), [transactions, todayISO]);
  if (!result) return null;

  const { items, extraCents, monthlyReserveCents, upcoming, window } = result;

  return (
    <ModuleSection
      title="Gastos que não vêm todo mês"
      description={`Meses em que uma categoria passou bem do normal, nos últimos ${window.length} meses com lançamentos.`}
      icon={CalendarClock}
      iconClassName="text-amber-400"
      testId="non-monthly-card"
    >
      {items.length === 0 ? (
        <p className="text-sm text-quantum-fgMuted">Nenhuma categoria teve um mês fora do normal. Seus gastos estão parecidos todo mês.</p>
      ) : (
        <>
          <div className="rounded-xl border border-quantum-border bg-quantum-bgSecondary/60 p-3">
            <p className="text-xs text-quantum-fgMuted">Para cobrir esses picos, separe por mês</p>
            <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-quantum-fg">{brl(monthlyReserveCents)}</p>
            <p className="mt-1 text-xs text-quantum-fgMuted">
              Nesses meses saíram {brl(extraCents)} acima do normal das categorias.
            </p>
          </div>

          {upcoming.length > 0 && (
            <div>
              <h3 className="text-xs font-semibold text-quantum-fgMuted">Nos próximos meses</h3>
              <ul className="mt-2 space-y-2">
                {upcoming.map(u => (
                  <li key={u.month} className="text-sm text-quantum-fg">
                    <span className="font-semibold">{cap(monthName(u.month))}</span>
                    {` pesou ${brl(u.extraCents)} a mais em ${monthName(u.basedOn)} de ${u.basedOn.slice(0, 4)}, em ${joinNames(u.categories.slice(0, 3))}.`}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h3 className="text-xs font-semibold text-quantum-fgMuted">Onde aconteceu</h3>
            <ul className="mt-2 divide-y divide-quantum-border">
              {items.slice(0, ITEM_ROWS).map(item => (
                <li key={item.category} className="py-2 first:pt-0 last:pb-0">
                  <div className="flex items-baseline justify-between gap-3 text-sm">
                    <span className="min-w-0 break-words font-medium text-quantum-fg">{item.category}</span>
                    <span className="shrink-0 font-mono font-semibold tabular-nums text-quantum-fg">{brl(item.extraCents)}</span>
                  </div>
                  <p className="mt-0.5 text-xs text-quantum-fgMuted">
                    Normal: {brl(item.normalCents)} por mês. Passou em {item.spikes.map(s => shortMonth(s.month)).join(', ')}.
                  </p>
                </li>
              ))}
            </ul>
            {items.length > ITEM_ROWS && (
              <p className="mt-2 text-xs text-quantum-fgMuted">E mais {items.length - ITEM_ROWS} {items.length - ITEM_ROWS === 1 ? 'categoria' : 'categorias'} com valores menores.</p>
            )}
          </div>
        </>
      )}
    </ModuleSection>
  );
}
