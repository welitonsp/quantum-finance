// Resumo dos gastos na entrada de Cartões: a última fatura e as três maiores
// categorias. Um toque abre a aba Gastos.
import { useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import type { CreditCardWithMetrics, Transaction } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';
import { buildCardStatement } from '../../../lib/cardStatement';
import { invoiceMonthLabel } from '../../../lib/cardCharts';
import { cardSpending, groupResolver, spentInvoices } from '../../../lib/cardSpending';
import { spendColors, spendIcon } from './spendStyles';

interface Props {
  card: CreditCardWithMetrics;
  transactions: readonly Transaction[];
  todayISO: string;
  onOpen: () => void;
}

export default function CardSpendingPreview({ card, transactions, todayISO, onOpen }: Props) {
  const { latest, lines } = useMemo(() => {
    const statement = buildCardStatement({ cardId: card.id, closingDay: card.closingDay, dueDay: card.dueDay, transactions, todayISO });
    const [invoice] = spentInvoices(statement);
    return { latest: invoice, lines: invoice ? cardSpending([invoice], groupResolver(statement)).lines.filter(l => l.cents > 0).slice(0, 3) : [] };
  }, [card.id, card.closingDay, card.dueDay, transactions, todayISO]);
  const colorOf = spendColors(lines.map(l => l.name));

  return (
    <button type="button" onClick={onOpen} className="block w-full rounded-xl border border-quantum-border p-3 text-left transition-colors hover:bg-quantum-cardHover">
      <span className="flex min-h-6 items-center justify-between gap-2 text-sm">
        <span className="font-semibold text-quantum-fg">Onde você mais gastou{latest && <span className="font-normal text-quantum-fgMuted"> · {invoiceMonthLabel(latest)}</span>}</span>
        <span className="inline-flex shrink-0 items-center font-semibold text-quantum-accent">Ver gastos <ChevronRight aria-hidden="true" className="h-4 w-4" /></span>
      </span>
      {lines.map(l => {
        const Icon = spendIcon(l.name);
        return (
          <span key={l.name} className="mt-2 block text-xs text-quantum-fg">
            <span className="flex items-center justify-between gap-2">
              <span className="flex min-w-0 items-center gap-1.5"><Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-quantum-fgMuted" /> <span className="truncate">{l.name}</span></span>
              <span className="shrink-0 font-semibold tabular-nums">{formatCurrency(fromCentavos(l.cents))}</span>
            </span>
            <span aria-hidden="true" className="mt-1 block h-1.5 rounded-full bg-quantum-bgSecondary">
              <span className="block h-full rounded-full" style={{ width: `${Math.max(2, (l.cents / lines[0]!.cents) * 100)}%`, background: colorOf(l.name) }} />
            </span>
          </span>
        );
      })}
      {lines.length === 0 && <span className="mt-1 block text-xs text-quantum-fgMuted">As categorias aparecem quando houver compras neste cartão.</span>}
    </button>
  );
}
